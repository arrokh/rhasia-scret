-- Revert email_verified_personal_vault_reset
-- Dropping this short-lived challenge table only invalidates outstanding email links.

DROP TABLE public.personal_vault_reset_email_confirmation_rate_limits;
DROP TABLE public.personal_vault_reset_email_challenges;
