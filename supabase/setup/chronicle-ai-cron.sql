-- Optional staging setup. Do not run until the Edge worker, bounded Free
-- account, and two Vault secrets are configured and tested in staging.
-- Required: chronicle_project_url, chronicle_worker_secret (dedicated bearer).
select cron.schedule('convosquad-chronicle-ai','*/10 * * * *',$job$
  select net.http_post(
    url := rtrim(u.decrypted_secret,'/')||'/functions/v1/generate-chronicle',
    headers := jsonb_build_object('Authorization','Bearer '||k.decrypted_secret,'Content-Type','application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  )
  from vault.decrypted_secrets u cross join vault.decrypted_secrets k
  where u.name='chronicle_project_url' and k.name='chronicle_worker_secret'
$job$);
