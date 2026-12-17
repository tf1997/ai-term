use ai_term_lib::domain::auth::credentials::{CredentialStore, MemoryCredentialStore};
use ai_term_lib::domain::connection::models::{AiProviderConfig, AiProviderType, ContextPolicy};
use ai_term_lib::domain::storage::sqlite::SqliteConfigStore;
use rusqlite::Connection;
use std::sync::Arc;

fn config(id: &str, model: &str) -> AiProviderConfig {
    AiProviderConfig {
        id: id.into(),
        provider: AiProviderType::OpenAiCompatible,
        base_url: "https://ai-gateway.company.com/v1".into(),
        model: model.into(),
        api_key_ref: format!("ai-provider:{id}"),
        api_key: Some("sk-test".into()),
        context_policy: ContextPolicy::ActiveCommandOutput,
        system_prompt: "You are an assistant for safe server operations.".into(),
        risk_policy: "confirm-dangerous".into(),
        timeout_seconds: 0,
        reasoning_effort: "default".into(),
    }
}

fn temp_db_path(name: &str) -> String {
    let path =
        std::env::temp_dir().join(format!("ai-term-{name}-{}.sqlite3", uuid::Uuid::new_v4()));
    path.to_string_lossy().into_owned()
}

#[test]
fn sqlite_store_moves_ai_api_keys_to_credential_store() {
    let credentials = Arc::new(MemoryCredentialStore::default());
    let store = SqliteConfigStore::with_credential_store(
        temp_db_path("ai-config-roundtrip"),
        credentials.clone(),
    );
    let saved = config("default", "gpt-4.1-mini");

    store.save_ai_provider_config(&saved).unwrap();

    assert_eq!(store.list_ai_provider_configs().unwrap(), vec![saved]);
    assert_eq!(
        credentials
            .get_secret("ai-provider:default")
            .unwrap()
            .as_deref(),
        Some("sk-test")
    );

    let connection = Connection::open(store.database_path()).unwrap();
    let raw: (String, Option<String>) = connection
        .query_row(
            "SELECT api_key_ref, api_key FROM ai_provider_configs WHERE id = ?1",
            ["default"],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(raw.0, "ai-provider:default");
    assert_eq!(raw.1, None);
}

#[test]
fn sqlite_store_updates_existing_ai_provider_config() {
    let store = SqliteConfigStore::new(temp_db_path("ai-config-update"));
    store
        .save_ai_provider_config(&config("default", "gpt-4.1-mini"))
        .unwrap();

    let updated = config("default", "gpt-4.1");
    store.save_ai_provider_config(&updated).unwrap();

    assert_eq!(
        store.get_ai_provider_config("default").unwrap(),
        Some(updated)
    );
}

#[test]
fn sqlite_store_persists_timeout_and_can_disable_it_again() {
    let database_path = temp_db_path("ai-config-timeout");
    let credentials = Arc::new(MemoryCredentialStore::default());
    let store = SqliteConfigStore::with_credential_store(&database_path, credentials.clone());
    let mut configured = config("timeout-config", "test-model");
    configured.timeout_seconds = 45;
    store.save_ai_provider_config(&configured).unwrap();
    drop(store);

    let reopened = SqliteConfigStore::with_credential_store(database_path, credentials);
    assert_eq!(
        reopened.list_ai_provider_configs().unwrap(),
        vec![configured.clone()]
    );
    configured.timeout_seconds = 0;
    reopened.save_ai_provider_config(&configured).unwrap();
    assert_eq!(
        reopened.get_ai_provider_config("timeout-config").unwrap(),
        Some(configured)
    );
}

#[test]
fn sqlite_store_deletes_ai_provider_configs_and_credentials() {
    let credentials = Arc::new(MemoryCredentialStore::default());
    let store = SqliteConfigStore::with_credential_store(
        temp_db_path("ai-config-delete"),
        credentials.clone(),
    );
    let saved = config("default", "gpt-4.1-mini");

    store.save_ai_provider_config(&saved).unwrap();

    assert!(store.delete_ai_provider_config("default").unwrap());
    assert!(!store.delete_ai_provider_config("missing").unwrap());
    assert!(store.list_ai_provider_configs().unwrap().is_empty());
    assert_eq!(credentials.get_secret("ai-provider:default").unwrap(), None);
}

#[test]
fn sqlite_store_allows_ai_config_without_api_key_ref() {
    let store = SqliteConfigStore::new(temp_db_path("ai-config-no-key"));
    let mut saved = config("default", "gpt-4.1-mini");
    saved.api_key_ref = "".into();
    saved.api_key = None;

    store.save_ai_provider_config(&saved).unwrap();

    assert_eq!(
        store.get_ai_provider_config("default").unwrap(),
        Some(saved)
    );
}

#[test]
fn sqlite_store_adds_legacy_api_key_column_to_existing_ai_config_table() {
    let database_path = temp_db_path("ai-config-api-key-migration");
    let connection = Connection::open(&database_path).unwrap();
    connection
        .execute_batch(
            r#"
            CREATE TABLE ai_provider_configs (
              id TEXT PRIMARY KEY NOT NULL,
              provider TEXT NOT NULL,
              base_url TEXT NOT NULL,
              model TEXT NOT NULL,
              api_key_ref TEXT NOT NULL,
              context_policy TEXT NOT NULL,
              system_prompt TEXT NOT NULL,
              risk_policy TEXT NOT NULL,
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            "#,
        )
        .unwrap();
    drop(connection);

    let store = SqliteConfigStore::new(database_path);
    let saved = config("company-gpt4", "gpt-4.1");

    store.save_ai_provider_config(&saved).unwrap();

    assert_eq!(
        store.get_ai_provider_config("company-gpt4").unwrap(),
        Some(saved)
    );
}

#[test]
fn sqlite_store_migrates_legacy_plaintext_ai_api_key_on_read() {
    let database_path = temp_db_path("ai-config-legacy-plaintext");
    let connection = Connection::open(&database_path).unwrap();
    connection
        .execute_batch(
            r#"
            CREATE TABLE ai_provider_configs (
              id TEXT PRIMARY KEY NOT NULL,
              provider TEXT NOT NULL,
              base_url TEXT NOT NULL,
              model TEXT NOT NULL,
              api_key_ref TEXT NOT NULL,
              api_key TEXT,
              context_policy TEXT NOT NULL,
              system_prompt TEXT NOT NULL,
              risk_policy TEXT NOT NULL,
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            INSERT INTO ai_provider_configs (
              id,
              provider,
              base_url,
              model,
              api_key_ref,
              api_key,
              context_policy,
              system_prompt,
              risk_policy
            ) VALUES (
              'legacy-gpt',
              'open-ai-compatible',
              'https://ai-gateway.company.com/v1',
              'gpt-4.1',
              '',
              'sk-legacy',
              'active-command-output',
              'You are an assistant for safe server operations.',
              'confirm-dangerous'
            );
            "#,
        )
        .unwrap();
    drop(connection);

    let credentials = Arc::new(MemoryCredentialStore::default());
    let store = SqliteConfigStore::with_credential_store(database_path, credentials.clone());
    let mut expected = config("legacy-gpt", "gpt-4.1");
    expected.api_key = Some("sk-legacy".into());

    let migrated = store.list_ai_provider_configs().unwrap();
    assert_eq!(migrated[0].timeout_seconds, 0);
    assert_eq!(migrated[0].reasoning_effort, "default");
    assert_eq!(migrated, vec![expected]);

    let connection = Connection::open(store.database_path()).unwrap();
    let raw: (String, Option<String>) = connection
        .query_row(
            "SELECT api_key_ref, api_key FROM ai_provider_configs WHERE id = ?1",
            ["legacy-gpt"],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(raw.0, "ai-provider:legacy-gpt");
    assert_eq!(raw.1, None);
    assert_eq!(
        credentials
            .get_secret("ai-provider:legacy-gpt")
            .unwrap()
            .as_deref(),
        Some("sk-legacy")
    );
}

#[test]
fn database_credentials_persist_ai_api_key_across_restart_and_delete_it_with_config() {
    let database_path = temp_db_path("ai-config-database-credentials");
    let store = SqliteConfigStore::with_database_credentials(&database_path);
    let saved = config("database-provider", "test-model");
    store.save_ai_provider_config(&saved).unwrap();
    drop(store);

    let reopened = SqliteConfigStore::with_database_credentials(&database_path);
    assert_eq!(
        reopened.get_ai_provider_config(&saved.id).unwrap(),
        Some(saved.clone())
    );
    assert_eq!(
        reopened.list_ai_provider_configs().unwrap(),
        vec![saved.clone()]
    );
    assert!(reopened.delete_ai_provider_config(&saved.id).unwrap());
    assert!(!reopened.delete_ai_provider_config(&saved.id).unwrap());
    drop(reopened);

    let connection = Connection::open(&database_path).unwrap();
    let key_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM credentials WHERE key = ?1 AND value IS NOT NULL",
            [&saved.api_key_ref],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(key_count, 0);
    drop(connection);

    let reopened = SqliteConfigStore::with_database_credentials(database_path);
    assert!(reopened.list_ai_provider_configs().unwrap().is_empty());
}
