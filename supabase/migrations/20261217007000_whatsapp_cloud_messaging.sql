-- T-037: WhatsApp Cloud provider metadata for delivery status webhooks.
-- `external_message_id` stores the Meta `wamid` returned by the Graph API so
-- the webhook can reconcile delivery failures against the exact message row.
-- Non-unique lookup index because a failed webhook is matched by wamid alone;
-- the partial unique index prevents persisting the same wamid twice per provider.

alter table public.message_log
  add column if not exists external_message_id text;

create index if not exists idx_message_log_external_message_id
  on public.message_log (external_message_id)
  where external_message_id is not null;

create unique index if not exists idx_message_log_provider_external_id
  on public.message_log (provider, external_message_id)
  where external_message_id is not null;
