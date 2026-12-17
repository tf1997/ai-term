use anyhow::{bail, Result};

use crate::domain::connection::models::AiProviderConfig;

pub fn validate_ai_config(config: &AiProviderConfig) -> Result<()> {
    validate_reasoning_effort(&config.reasoning_effort)?;
    if config.id.trim().is_empty() {
        bail!("ai config id is required");
    }
    if config.risk_policy != "confirm-dangerous" {
        bail!("unsupported risk policy");
    }
    Ok(())
}

pub(crate) fn validate_reasoning_effort(effort: &str) -> Result<()> {
    if !matches!(effort, "default" | "low" | "medium" | "high" | "xhigh") {
        bail!("unsupported reasoning effort: {effort}");
    }
    Ok(())
}

pub(crate) fn apply_reasoning_effort(
    payload: &mut serde_json::Value,
    config: &AiProviderConfig,
) -> Result<()> {
    validate_reasoning_effort(&config.reasoning_effort)?;
    if config.reasoning_effort != "default" {
        payload["reasoning_effort"] = config.reasoning_effort.clone().into();
        if let Some(object) = payload.as_object_mut() {
            object.remove("temperature");
        }
    }
    Ok(())
}

pub fn redact_ai_config(config: &AiProviderConfig) -> AiProviderConfig {
    let mut redacted = config.clone();
    if !redacted.api_key_ref.trim().is_empty() {
        redacted.api_key_ref = "configured".to_string();
    }
    redacted.api_key = None;
    redacted
}
