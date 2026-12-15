use serde::Serialize;

#[derive(Debug, Clone, Serialize, thiserror::Error)]
#[error("{message}")]
pub struct AppError {
    pub code: String,
    pub message: String,
}
pub type Result<T> = std::result::Result<T, AppError>;
impl AppError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new("invalid", message)
    }
    pub fn cancelled() -> Self {
        Self::new("cancelled", "This request was replaced or cancelled.")
    }
}
impl From<std::io::Error> for AppError {
    fn from(error: std::io::Error) -> Self {
        let message = match error.kind() {
            std::io::ErrorKind::PermissionDenied => {
                "OpenShelf cannot write to its library folder. Check the folder permissions.".into()
            }
            std::io::ErrorKind::StorageFull => {
                "There is not enough disk space to finish this operation.".into()
            }
            _ => format!("The library could not be read or saved: {error}"),
        };
        Self::new("storage", message)
    }
}
impl From<reqwest::Error> for AppError {
    fn from(error: reqwest::Error) -> Self {
        if error.is_timeout() {
            Self::new(
                "timeout",
                "The service took too long to respond. Please try again.",
            )
        } else {
            Self::new("network", "Could not reach the audiobook service. Check your connection or use your downloads.")
        }
    }
}
impl From<serde_json::Error> for AppError {
    fn from(_: serde_json::Error) -> Self {
        Self::new(
            "metadata",
            "The service returned metadata OpenShelf could not read.",
        )
    }
}
