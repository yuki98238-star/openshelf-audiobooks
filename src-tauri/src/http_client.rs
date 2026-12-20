use crate::error::{AppError, Result};
use governor::{DefaultDirectRateLimiter, Quota, RateLimiter};
use reqwest::{header, Method, Response, StatusCode};
use std::{
    num::NonZeroU32,
    sync::Arc,
    time::{Duration, SystemTime},
};
use tokio::{sync::Mutex, time::Instant};
use tokio_util::sync::CancellationToken;
use url::Url;

pub struct HttpClient {
    client: reqwest::Client,
    network: std::sync::RwLock<CancellationToken>,
    limiter: Arc<DefaultDirectRateLimiter>,
    schedule: Mutex<Schedule>,
    search_period: Duration,
    retry_base: Duration,
    #[cfg(test)]
    allow_test_hosts: bool,
}
struct Schedule {
    next_search: Instant,
    blocked_until: Instant,
}
impl HttpClient {
    #[cfg(test)]
    pub(crate) fn for_tests() -> Self {
        let mut client = Self::configured(
            Duration::from_millis(1),
            Duration::from_millis(1),
            Duration::from_millis(1),
        )
        .unwrap();
        client.allow_test_hosts = true;
        client
    }
    pub fn new() -> Result<Self> {
        Self::configured(
            Duration::from_secs(2),
            Duration::from_millis(400),
            Duration::from_secs(2),
        )
    }
    fn configured(search_period: Duration, period: Duration, retry_base: Duration) -> Result<Self> {
        let client = reqwest::Client::builder()
            .user_agent(concat!(
                "OpenShelf-Audiobooks/",
                env!("CARGO_PKG_VERSION"),
                " (public-domain audiobook desktop client)"
            ))
            .connect_timeout(Duration::from_secs(12))
            .read_timeout(Duration::from_secs(30))
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .build()?;
        let quota = Quota::with_period(period)
            .ok_or_else(|| AppError::invalid("Invalid HTTP quota."))?
            .allow_burst(NonZeroU32::MIN);
        Ok(Self {
            client,
            network: Default::default(),
            limiter: Arc::new(RateLimiter::direct(quota)),
            schedule: Mutex::new(Schedule {
                next_search: Instant::now(),
                blocked_until: Instant::now(),
            }),
            search_period,
            retry_base,
            #[cfg(test)]
            allow_test_hosts: false,
        })
    }
    // Each online interval gets its own token so pending requests cannot
    // accidentally resume after a rapid offline/online switch.
    pub fn set_offline(&self, offline: bool) {
        let mut network = self.network.write().unwrap_or_else(|e| e.into_inner());
        if offline {
            network.cancel();
        } else if network.is_cancelled() {
            *network = CancellationToken::new();
        }
    }
    pub fn network(&self) -> CancellationToken {
        self.network
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }
    async fn wait_turn(&self, search: bool) -> Result<()> {
        loop {
            self.limiter.until_ready().await;
            let mut schedule = self.schedule.lock().await;
            let now = Instant::now();
            let until = if search {
                schedule.next_search.max(schedule.blocked_until)
            } else {
                schedule.blocked_until
            };
            if until <= now {
                if search {
                    schedule.next_search = now + self.search_period;
                }
                return Ok(());
            }
            if until.duration_since(now) > Duration::from_secs(45) {
                return Err(AppError::new(
                    "rate_limited",
                    "The service has asked OpenShelf to wait. Try again later.",
                ));
            }
            drop(schedule);
            tokio::time::sleep_until(until).await;
        }
    }
    fn validate(&self, url: &Url) -> Result<()> {
        #[cfg(test)]
        if self.allow_test_hosts && url.host_str() == Some("127.0.0.1") {
            return Ok(());
        }
        validate_provider_url(url)
    }
    pub async fn request(
        &self,
        original: &str,
        search: bool,
        range: Option<&str>,
        head: bool,
    ) -> Result<Response> {
        let network = self.network();
        tokio::select! {
            biased;
            _ = network.cancelled() => Err(AppError::new("offline", "Offline mode is enabled.")),
            result = self.request_online(original,search,range,head) => result
        }
    }
    async fn request_online(
        &self,
        original: &str,
        search: bool,
        range: Option<&str>,
        head: bool,
    ) -> Result<Response> {
        let original =
            Url::parse(original).map_err(|_| AppError::invalid("Invalid provider address."))?;
        self.validate(&original)?;
        for attempt in 0..=3u32 {
            let mut url = original.clone();
            let mut retry = false;
            for redirects in 0..=5 {
                self.validate(&url)?;
                self.wait_turn(search).await?;
                let mut request = self
                    .client
                    .request(if head { Method::HEAD } else { Method::GET }, url.clone());
                if let Some(range) = range {
                    request = request.header(header::RANGE, range);
                }
                let response = request.send().await?;
                let status = response.status();
                if status.is_redirection() {
                    if redirects == 5 {
                        return Err(AppError::new(
                            "network",
                            "The service redirected too many times.",
                        ));
                    }
                    let location = response
                        .headers()
                        .get(header::LOCATION)
                        .and_then(|h| h.to_str().ok())
                        .ok_or_else(|| {
                            AppError::new("network", "The service returned an invalid redirect.")
                        })?;
                    url = url
                        .join(location)
                        .map_err(|_| AppError::invalid("Invalid redirect address."))?;
                    continue;
                }
                if status == StatusCode::TOO_MANY_REQUESTS
                    || status == StatusCode::SERVICE_UNAVAILABLE
                {
                    let header_delay = response
                        .headers()
                        .get(header::RETRY_AFTER)
                        .and_then(|v| v.to_str().ok())
                        .and_then(retry_after)
                        .unwrap_or_default();
                    let exponential = self.retry_base.saturating_mul(2u32.pow(attempt));
                    let jitter =
                        Duration::from_millis(u64::from(uuid::Uuid::new_v4().as_bytes()[0]));
                    let delay = header_delay.max(exponential + jitter);
                    let mut schedule = self.schedule.lock().await;
                    let now = Instant::now();
                    let until = now
                        .checked_add(delay)
                        .unwrap_or_else(|| now + Duration::from_secs(365 * 86400));
                    schedule.blocked_until = schedule.blocked_until.max(until);
                    drop(schedule);
                    if delay > Duration::from_secs(45) || attempt == 3 {
                        return Err(AppError::new(
                            "rate_limited",
                            format!(
                                "The audiobook service is busy. Try again in {} seconds.",
                                delay.as_secs().max(1)
                            ),
                        ));
                    }
                    retry = true;
                    break;
                }
                if !status.is_success() && status != StatusCode::RANGE_NOT_SATISFIABLE {
                    return Err(AppError::new(
                        if status.is_server_error() || status == StatusCode::REQUEST_TIMEOUT {
                            "transient"
                        } else {
                            "service"
                        },
                        format!(
                            "The audiobook service returned HTTP {}. Please try again later.",
                            status.as_u16()
                        ),
                    ));
                }
                return Ok(response);
            }
            if !retry {
                break;
            }
        }
        Err(AppError::new(
            "service",
            "The audiobook service is temporarily unavailable.",
        ))
    }
    pub async fn bytes(&self, url: &str, search: bool, limit: usize) -> Result<Vec<u8>> {
        let operation = async {
            let mut response = self.request(url, search, None, false).await?;
            if response
                .content_length()
                .is_some_and(|size| size > limit as u64)
            {
                return Err(AppError::new(
                    "metadata",
                    "The service response is larger than expected.",
                ));
            }
            let mut bytes = Vec::new();
            while let Some(chunk) = response.chunk().await? {
                if bytes.len().saturating_add(chunk.len()) > limit {
                    return Err(AppError::new(
                        "metadata",
                        "The service response is larger than expected.",
                    ));
                }
                bytes.extend_from_slice(&chunk);
            }
            Ok(bytes)
        };
        let network = self.network();
        tokio::select! {
            biased;
            _ = network.cancelled() => Err(AppError::new("offline","Offline mode is enabled.")),
            result = tokio::time::timeout(Duration::from_secs(90), operation) => result.map_err(|_| {
                AppError::new("timeout", "The audiobook service took too long to respond.")
            })?
        }
    }
    pub async fn json(&self, url: &str, search: bool) -> Result<serde_json::Value> {
        let bytes = self.bytes(url, search, 16 * 1024 * 1024).await?;
        crate::storage::background(move || Ok(serde_json::from_slice(&bytes)?)).await
    }
}
pub fn validate_provider_url(url: &Url) -> Result<()> {
    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    let allowed = host == "librivox.org"
        || host == "www.librivox.org"
        || host == "archive.org"
        || host.ends_with(".archive.org");
    if url.scheme() != "https"
        || !allowed
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some_and(|p| p != 443)
    {
        return Err(AppError::invalid(
            "This address is not a supported audiobook provider.",
        ));
    }
    Ok(())
}
pub fn canonical_url(raw: &str) -> Result<Url> {
    let mut url =
        Url::parse(raw).map_err(|_| AppError::invalid("The source address is invalid."))?;
    if url.scheme() == "http" {
        let _ = url.set_scheme("https");
    }
    validate_provider_url(&url)?;
    Ok(url)
}
pub fn retry_after(value: &str) -> Option<Duration> {
    value
        .trim()
        .parse::<u64>()
        .ok()
        .map(Duration::from_secs)
        .or_else(|| {
            httpdate::parse_http_date(value)
                .ok()
                .map(|date| date.duration_since(SystemTime::now()).unwrap_or_default())
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use wiremock::{matchers::method, Mock, MockServer, ResponseTemplate};
    #[tokio::test]
    async fn concurrent_searches_respect_two_second_spacing() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(200).set_body_string("{}"))
            .mount(&server)
            .await;
        let mut client = HttpClient::configured(
            Duration::from_secs(2),
            Duration::from_millis(1),
            Duration::from_millis(1),
        )
        .unwrap();
        client.allow_test_hosts = true;
        let starts = Arc::new(Mutex::new(Vec::new()));
        let client = Arc::new(client);
        let mut handles = vec![];
        for _ in 0..3 {
            let (client, starts, uri) = (client.clone(), starts.clone(), server.uri());
            handles.push(tokio::spawn(async move {
                client.request(&uri, true, None, false).await.unwrap();
                starts.lock().await.push(Instant::now());
            }));
        }
        for handle in handles {
            handle.await.unwrap();
        }
        let mut times = starts.lock().await.clone();
        times.sort();
        assert!(times
            .windows(2)
            .all(|w| w[1].duration_since(w[0]) >= Duration::from_millis(1980)));
    }
    #[tokio::test]
    async fn retries_429_with_retry_after_then_succeeds() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "1"))
            .up_to_n_times(1)
            .with_priority(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(200).set_body_string("{}"))
            .with_priority(2)
            .mount(&server)
            .await;
        let mut client = HttpClient::configured(
            Duration::from_millis(1),
            Duration::from_millis(1),
            Duration::from_millis(1),
        )
        .unwrap();
        client.allow_test_hosts = true;
        let start = Instant::now();
        assert_eq!(
            client
                .request(&server.uri(), false, None, false)
                .await
                .unwrap()
                .status(),
            200
        );
        assert!(start.elapsed() >= Duration::from_secs(1));
        assert_eq!(server.received_requests().await.unwrap().len(), 2);
    }
    #[test]
    fn rejects_untrusted_urls_and_parses_http_date() {
        for raw in [
            "https://archive.org.evil.test/book",
            "https://127.0.0.1/book",
            "file:///etc/passwd",
            "https://user@archive.org/a",
        ] {
            assert!(canonical_url(raw).is_err());
        }
        assert!(canonical_url("http://www.archive.org/details/book").is_ok());
        assert_eq!(retry_after("3"), Some(Duration::from_secs(3)));
        assert_eq!(
            retry_after("Wed, 21 Oct 2015 07:28:00 GMT"),
            Some(Duration::ZERO)
        );
    }

    #[tokio::test]
    async fn going_offline_interrupts_waiting_requests_and_reopening_starts_fresh() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(200).set_body_string("ok"))
            .mount(&server)
            .await;
        let client = HttpClient::for_tests();
        client.schedule.lock().await.next_search = Instant::now() + Duration::from_secs(10);
        let original = client.network();
        let url = server.uri();
        let pending = client.bytes(&url, true, 64);
        tokio::pin!(pending);
        assert!(
            tokio::time::timeout(Duration::from_millis(25), &mut pending)
                .await
                .is_err()
        );
        client.set_offline(true);
        assert_eq!(pending.await.unwrap_err().code, "offline");
        assert_eq!(
            client
                .request(&url, false, None, false)
                .await
                .unwrap_err()
                .code,
            "offline"
        );
        assert!(server.received_requests().await.unwrap().is_empty());
        client.set_offline(false);
        assert!(original.is_cancelled());
        assert_eq!(&client.bytes(&url, false, 64).await.unwrap(), b"ok");
    }
    #[tokio::test]
    async fn extended_retry_after_blocks_subsequent_requests_without_sleeping_forever() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(
                ResponseTemplate::new(503).insert_header("Retry-After", "18446744073709551615"),
            )
            .expect(1)
            .mount(&server)
            .await;
        let client = HttpClient::for_tests();
        for _ in 0..2 {
            let result = tokio::time::timeout(
                Duration::from_secs(2),
                client.bytes(&server.uri(), false, 100),
            )
            .await
            .unwrap();
            assert_eq!(result.unwrap_err().code, "rate_limited");
        }
    }
}
