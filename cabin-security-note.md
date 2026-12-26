# Make production Supabase access an explicit choice for local Cabin builds

Hi! While setting up a self-hosted fork, I noticed the checked-in Cabin page
has a Supabase project already configured. The client picks its live backend
when both settings are present. Someone serving a fresh checkout locally could
start a login or send requests to the original project while expecting sample
data.

I reviewed the public source at `5f160d5799d2533657031858c03ddf8a99b76314`.
I did not authenticate against the original project, query its database, or
test its permissions. I have no evidence of unauthorized access. Supabase
[documents public client keys](https://supabase.com/docs/guides/getting-started/api-keys)
as browser-visible. The project selection default is the concern here.

Could a fresh checkout use sample data until the operator supplies a deployment
configuration? A visible environment label and a test that a default local build
makes no requests to production would help prevent accidental connections.

Two related privacy checks might be worth adding to the release checklist.
Please confirm that signing out clears cached house details on shared devices
and that calendar subscription URLs are redacted in logs. Those links act as
credentials. I haven't verified the deployed cache or logging configuration.

Thanks for publishing the source.
