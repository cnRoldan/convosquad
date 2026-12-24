-- OPTIONAL. Never execute automatically as a migration. Enable only a
-- reviewed pilot club, with TWITCH_DISCOVERY_MODE=metadata-pilot and test the
-- worker through the real entry point before enabling. Use a dedicated secret.
-- Required Vault secrets: twitch_discovery_project_url, twitch_discovery_worker_secret.
select cron.schedule('convosquad-twitch-archive-discovery','*/15 * * * *',$job$
 select net.http_post(
  url := rtrim(u.decrypted_secret,'/')||'/functions/v1/discover-twitch-archives',
  headers := jsonb_build_object('Authorization','Bearer '||k.decrypted_secret,'Content-Type','application/json'),
  body := '{}'::jsonb,
  timeout_milliseconds := 25000
 )
 from vault.decrypted_secrets u cross join vault.decrypted_secrets k
 where u.name='twitch_discovery_project_url' and k.name='twitch_discovery_worker_secret'
$job$);
