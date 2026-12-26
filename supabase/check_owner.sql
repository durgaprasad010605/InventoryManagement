-- Run privately in the SQL Editor. Compare the email to your local owner configuration.
select p.username, u.email, u.email_confirmed_at is not null as confirmed
from public.profiles p join auth.users u on u.id = p.id;