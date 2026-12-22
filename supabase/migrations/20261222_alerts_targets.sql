-- Room for up to 40 target prices inside the alert choices
alter table public.notification_settings drop constraint if exists notification_settings_alerts_check;
alter table public.notification_settings add constraint notification_settings_alerts_check check (pg_column_size(alerts) < 8000);
