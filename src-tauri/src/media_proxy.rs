use crate::{
    error::{AppError, Result},
    Services,
};
use axum::{
    body::Body,
    extract::{Path, RawQuery, State},
    http::{header, HeaderMap, Method, Response, StatusCode},
    routing::get,
    Router,
};
use futures_util::StreamExt;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::net::TcpListener;
use tokio_util::io::ReaderStream;

pub async fn start(services: Arc<Services>) -> Result<String> {
    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).await?;
    let address = listener.local_addr()?;
    let router = Router::new()
        .route("/media/{token}/{book}/{track}", get(stream).head(stream))
        .with_state(services);
    tauri::async_runtime::spawn(async move {
        if let Err(error) = axum::serve(listener, router).await {
            eprintln!("OpenShelf media service stopped: {error}");
        }
    });
    Ok(format!("http://{address}"))
}
async fn stream(
    State(services): State<Arc<Services>>,
    Path((token, book_id, index)): Path<(String, String, usize)>,
    RawQuery(query): RawQuery,
    headers: HeaderMap,
    method: Method,
) -> Response<Body> {
    let origin = headers.get(header::ORIGIN).cloned();
    if let Some(value) = &origin {
        if !allowed_origin(value.to_str().unwrap_or_default()) {
            return failure(StatusCode::FORBIDDEN, "Origin not allowed");
        }
    }
    let mut response = serve(services, token, book_id, index, headers, method, query).await;
    if let Some(value) = origin {
        response
            .headers_mut()
            .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, value);
        response
            .headers_mut()
            .insert(header::VARY, header::HeaderValue::from_static("Origin"));
    }
    response
}
fn allowed_origin(origin: &str) -> bool {
    matches!(
        origin,
        "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost"
    ) || (cfg!(debug_assertions) && origin == "http://127.0.0.1:1420")
}
async fn serve(
    services: Arc<Services>,
    token: String,
    book_id: String,
    index: usize,
    headers: HeaderMap,
    method: Method,
    query: Option<String>,
) -> Response<Body> {
    if token != services.media_token {
        return failure(StatusCode::NOT_FOUND, "Recording not found");
    }
    let book = match services.storage.book(&book_id).await {
        Ok(book) => book,
        Err(_) => return failure(StatusCode::NOT_FOUND, "Recording not found"),
    };
    let Some(track) = book.tracks.get(index) else {
        return failure(StatusCode::NOT_FOUND, "Chapter not found");
    };
    let range = headers.get(header::RANGE).and_then(|v| v.to_str().ok());
    if range.is_some_and(|r| !valid_range(r)) {
        return failure(StatusCode::RANGE_NOT_SATISFIABLE, "Unsupported range");
    }
    let local = services.storage.local_track(&book_id, track).await;
    if query.is_some() {
        #[cfg(target_os = "linux")]
        if query.as_deref() == Some("voice") {
            if local.is_none() && services.storage.library.lock().await.preferences.offline {
                return failure(StatusCode::SERVICE_UNAVAILABLE, "Offline mode is enabled");
            }
            return services
                .voice
                .serve(&services.http, track, local, range, method == Method::HEAD)
                .await;
        }
        return failure(StatusCode::NOT_FOUND, "Unknown audio format");
    }
    if let Some(path) = local {
        return local_file(&path, range, method == Method::HEAD)
            .await
            .unwrap_or_else(|error| failure(StatusCode::INTERNAL_SERVER_ERROR, &error.message));
    }
    if services.storage.library.lock().await.preferences.offline {
        return failure(StatusCode::SERVICE_UNAVAILABLE, "Offline mode is enabled");
    }
    let network = services.http.network();
    let upstream = match services
        .http
        .request(&track.url, false, range, method == Method::HEAD)
        .await
    {
        Ok(response) => response,
        Err(error) => return failure(StatusCode::BAD_GATEWAY, &error.message),
    };
    let mut response = Response::builder()
        .status(upstream.status())
        .header(header::CACHE_CONTROL, "no-store")
        .header("X-Content-Type-Options", "nosniff");
    for name in [
        header::CONTENT_TYPE,
        header::CONTENT_LENGTH,
        header::CONTENT_RANGE,
        header::ACCEPT_RANGES,
        header::ETAG,
        header::LAST_MODIFIED,
    ] {
        if let Some(value) = upstream.headers().get(&name) {
            response = response.header(name, value.clone());
        }
    }
    let body = if method == Method::HEAD {
        Body::empty()
    } else {
        Body::from_stream(
            upstream
                .bytes_stream()
                .take_until(network.cancelled_owned()),
        )
    };
    response
        .body(body)
        .unwrap_or_else(|_| failure(StatusCode::BAD_GATEWAY, "Invalid media response"))
}
async fn local_file(
    path: &std::path::Path,
    range: Option<&str>,
    head: bool,
) -> Result<Response<Body>> {
    let mut file = tokio::fs::File::open(path).await?;
    let size = file.metadata().await?.len();
    let Some((start, length)) = byte_range(range, size) else {
        let mut response = failure(StatusCode::RANGE_NOT_SATISFIABLE, "Unsupported range");
        response.headers_mut().insert(
            header::CONTENT_RANGE,
            format!("bytes */{size}")
                .parse()
                .map_err(|_| AppError::invalid("Invalid file size."))?,
        );
        return Ok(response);
    };
    file.seek(std::io::SeekFrom::Start(start)).await?;
    let mut response = Response::builder()
        .status(if range.is_some() {
            StatusCode::PARTIAL_CONTENT
        } else {
            StatusCode::OK
        })
        .header(header::CONTENT_TYPE, "audio/mpeg")
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, length)
        .header(header::CACHE_CONTROL, "no-store")
        .header("X-Content-Type-Options", "nosniff");
    if range.is_some() {
        response = response.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{}/{size}", start + length - 1),
        );
    }
    let body = if head {
        Body::empty()
    } else {
        Body::from_stream(ReaderStream::new(file.take(length)))
    };
    response
        .body(body)
        .map_err(|_| AppError::new("playback", "The downloaded chapter could not be opened."))
}
pub(crate) fn byte_range(range: Option<&str>, size: u64) -> Option<(u64, u64)> {
    let Some(range) = range else {
        return Some((0, size));
    };
    if !valid_range(range) || size == 0 {
        return None;
    }
    let (start, end) = range.strip_prefix("bytes=")?.split_once('-')?;
    if start.is_empty() {
        let length = end.parse::<u64>().ok()?.min(size);
        return (length > 0).then_some((size - length, length));
    }
    let start = start.parse::<u64>().ok()?;
    let end = if end.is_empty() {
        size - 1
    } else {
        end.parse::<u64>().ok()?.min(size - 1)
    };
    (start < size && start <= end).then(|| (start, end - start + 1))
}
pub fn valid_range(range: &str) -> bool {
    let Some(value) = range.strip_prefix("bytes=") else {
        return false;
    };
    let Some((start, end)) = value.split_once('-') else {
        return false;
    };
    !(start.is_empty() && end.is_empty())
        && start.bytes().all(|b| b.is_ascii_digit())
        && end.bytes().all(|b| b.is_ascii_digit())
        && range.len() < 80
}
pub(crate) fn failure(status: StatusCode, message: &str) -> Response<Body> {
    let mut response = Response::new(Body::from(message.to_owned()));
    *response.status_mut() = status;
    response
}
pub fn playback_url(origin: &str, token: &str, id: &str, track: usize) -> Result<String> {
    let mut url = url::Url::parse(origin)
        .map_err(|_| AppError::new("playback", "The audio service is not ready."))?;
    url.path_segments_mut()
        .map_err(|_| AppError::new("playback", "The audio service is not ready."))?
        .extend(["media", token, id, &track.to_string()]);
    Ok(url.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn local_audio_ranges_stream_exact_bytes_and_support_head() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("chapter.mp3");
        tokio::fs::write(&path, b"0123456789").await.unwrap();
        let response = local_file(&path, Some("bytes=4-7"), false).await.unwrap();
        assert_eq!(response.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(response.headers()[header::CONTENT_RANGE], "bytes 4-7/10");
        assert_eq!(
            axum::body::to_bytes(response.into_body(), 20)
                .await
                .unwrap(),
            &b"4567"[..]
        );
        let response = local_file(&path, None, true).await.unwrap();
        assert_eq!(response.headers()[header::CONTENT_LENGTH], "10");
        assert!(axum::body::to_bytes(response.into_body(), 20)
            .await
            .unwrap()
            .is_empty());
        assert_eq!(
            local_file(&path, Some("bytes=10-"), false)
                .await
                .unwrap()
                .status(),
            StatusCode::RANGE_NOT_SATISFIABLE
        );
        assert_eq!(byte_range(Some("bytes=-3"), 10), Some((7, 3)));
        assert_eq!(byte_range(Some("bytes=9-999"), 10), Some((9, 1)));
        assert_eq!(byte_range(Some("bytes=7-2"), 10), None);
        assert_eq!(byte_range(Some("bytes=-0"), 10), None);
        assert_eq!(byte_range(Some("bytes=0-2,4-8"), 10), None);
    }

    #[tokio::test]
    async fn loopback_requires_token_and_trusted_webview_and_never_streams_remote_offline() {
        use crate::models::{Book, Track};
        let dir = tempfile::tempdir().unwrap();
        let s = Services::open(dir.path().into()).await.unwrap();
        let id = "ia:recording";
        let track = Track {
            id: "chapter".into(),
            url: "https://archive.org/download/recording/one.mp3".into(),
            size: 5,
            ..Default::default()
        };
        s.storage
            .remember(vec![Book {
                id: id.into(),
                tracks: vec![track.clone()],
                ..Default::default()
            }])
            .await
            .unwrap();
        s.storage.library.lock().await.preferences.offline = true;
        s.http.set_offline(true);
        let origin = s.media_origin.read().await.clone();
        let url = playback_url(&origin, &s.media_token, id, 0).unwrap();
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let foreign = client
            .get(&url)
            .header("Origin", "https://example.org")
            .send()
            .await
            .unwrap();
        assert_eq!(foreign.status(), 403);
        assert!(!foreign
            .headers()
            .contains_key(header::ACCESS_CONTROL_ALLOW_ORIGIN));
        let invalid = playback_url(&origin, "wrong", id, 0).unwrap();
        #[cfg(target_os = "linux")]
        {
            let voice = format!("{url}?voice");
            let blocked = client
                .get(&voice)
                .header("Origin", "https://example.org")
                .send()
                .await
                .unwrap();
            assert_eq!(blocked.status(), 403);
            assert_eq!(
                client
                    .get(format!("{invalid}?voice"))
                    .send()
                    .await
                    .unwrap()
                    .status(),
                404
            );
            assert_eq!(client.get(&voice).send().await.unwrap().status(), 503);
        }
        assert_eq!(client.get(invalid).send().await.unwrap().status(), 404);
        assert_eq!(client.get(&url).send().await.unwrap().status(), 503);
        s.storage.checked_folder(id, true).await.unwrap();
        let path = s.storage.audio_path(id, &track.id).await;
        tokio::fs::write(&path, b"audio").await.unwrap();
        #[cfg(target_os = "linux")]
        {
            // An unsupported local recording leaves the original MP3 accessible.
            let response = client.get(format!("{url}?voice")).send().await.unwrap();
            assert_eq!(response.status(), 422);
        }
        let local = client
            .get(url)
            .header("Origin", "tauri://localhost")
            .header("Range", "bytes=2-4")
            .send()
            .await
            .unwrap();
        assert_eq!(local.status(), 206);
        assert_eq!(
            local.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN],
            "tauri://localhost"
        );
        assert_eq!(local.bytes().await.unwrap().as_ref(), b"dio");
    }
}
