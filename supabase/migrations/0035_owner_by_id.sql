-- PT-9: the owner is recognised by account id, not email address.
-- An email address can change (or, with sign-up auto-confirm on, be claimed before the owner registers it); the
-- account id cannot. owner_uid() is the single place the id lives. The six functions that checked the email are
-- rewritten from their stored definitions (pg_get_functiondef), so their bodies stay exactly as they were apart
-- from the check; the migration fails if any email check is left behind.

create or replace function owner_uid() returns uuid
language sql immutable as $$ select 'cbad69ae-e3a9-4584-9f72-fc52da237fc7'::uuid $$;

do $mig$
declare
  f text;
  d text;
begin
  foreach f in array array['billing_is_owner()', 'owner_views_free(uuid)', 'has_access(uuid)',
                           'admin_stats()', 'admin_funnel()', 'admin_users()'] loop
    d := pg_get_functiondef(f::regprocedure);
    -- SQL / plpgsql checks on the signed-in user's JWT email
    d := replace(d, $q$lower(coalesce(auth.jwt() ->> 'email', '')) <> 'savalgiabhilash@gmail.com'$q$,
                    $q$auth.uid() is distinct from owner_uid()$q$);
    d := replace(d, $q$lower(coalesce(auth.jwt() ->> 'email', '')) = 'savalgiabhilash@gmail.com'$q$,
                    $q$coalesce(auth.uid() = owner_uid(), false)$q$);
    -- checks on a given user id against auth.users
    d := replace(d, $q$lower(u.email) = 'savalgiabhilash@gmail.com'$q$, $q$u.id = owner_uid()$q$);
    if position('savalgiabhilash@gmail.com' in d) > 0 then
      raise exception 'PT-9: an email owner check is left in %', f;
    end if;
    execute d;
  end loop;
end
$mig$;
