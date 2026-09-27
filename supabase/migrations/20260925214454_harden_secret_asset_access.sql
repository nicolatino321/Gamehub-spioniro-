-- The private asset path is resolved only inside the Edge Function.
revoke execute on function public.account_secret_asset_access(text,text,text) from public, anon, authenticated;
grant execute on function public.account_secret_asset_access(text,text,text) to service_role;
