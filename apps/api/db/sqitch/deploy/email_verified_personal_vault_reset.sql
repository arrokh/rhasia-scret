-- Deploy email_verified_personal_vault_reset
-- One-time, purpose-specific, server-side digests only; no raw reset token or email is stored.

BEGIN;

CREATE TABLE public.personal_vault_reset_email_challenges (
    id text NOT NULL,
    application_user_id text NOT NULL,
    token_digest bytea NOT NULL,
    verified_email_digest bytea NOT NULL,
    expires_at timestamp(3) without time zone NOT NULL,
    consumed_at timestamp(3) without time zone,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT personal_vault_reset_email_challenges_pkey PRIMARY KEY (id),
    CONSTRAINT personal_vault_reset_email_challenges_token_digest_key UNIQUE (token_digest),
    CONSTRAINT personal_vault_reset_email_challenges_token_digest_length CHECK (octet_length(token_digest) = 32),
    CONSTRAINT personal_vault_reset_email_challenges_email_digest_length CHECK (octet_length(verified_email_digest) = 32),
    CONSTRAINT personal_vault_reset_email_challenges_application_user_id_fkey
        FOREIGN KEY (application_user_id) REFERENCES public.application_users(id) ON UPDATE CASCADE ON DELETE CASCADE
);

CREATE INDEX personal_vault_reset_email_challenges_user_id_created_at_idx
    ON public.personal_vault_reset_email_challenges USING btree (application_user_id, created_at DESC);

CREATE INDEX personal_vault_reset_email_challenges_expires_at_idx
    ON public.personal_vault_reset_email_challenges USING btree (expires_at);

CREATE TABLE public.personal_vault_reset_email_confirmation_rate_limits (
    bucket_kind text NOT NULL,
    bucket_digest bytea NOT NULL,
    window_started_at timestamp(3) without time zone NOT NULL,
    expires_at timestamp(3) without time zone NOT NULL,
    request_count integer NOT NULL,
    CONSTRAINT personal_vault_reset_email_confirmation_rate_limits_pkey
        PRIMARY KEY (bucket_kind, bucket_digest, window_started_at),
    CONSTRAINT personal_vault_reset_confirmation_bucket_kind_check
        CHECK (bucket_kind IN ('token', 'client_ip')),
    CONSTRAINT personal_vault_reset_confirmation_digest_length_check
        CHECK (octet_length(bucket_digest) = 32),
    CONSTRAINT personal_vault_reset_confirmation_request_count_check
        CHECK (request_count > 0)
);

CREATE INDEX personal_vault_reset_confirmation_expires_at_idx
    ON public.personal_vault_reset_email_confirmation_rate_limits USING btree (expires_at);

ALTER TABLE public.personal_vault_reset_email_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_vault_reset_email_confirmation_rate_limits ENABLE ROW LEVEL SECURITY;

COMMIT;
