-- Pro's monthly AI credit allowance drops from 200 to 80 (2026-12-17). Ask AI moved to Claude Sonnet 5.5 (~$0.019 an
-- answer), so 200 credits could cost more than a Pro month nets (~$3.35); 80 is at most ~$1.52. Free stays 20.
-- credits_state() and spend_credits(n) are rewritten from their stored definitions (as in 0035), changing only the
-- allowance; the migration fails if the old number is left in either.

do $mig$
declare
  f text;
  d text;
begin
  foreach f in array array['credits_state()', 'spend_credits(integer)'] loop
    d := pg_get_functiondef(f::regprocedure);
    d := replace(d, 'then 200 else 20', 'then 80 else 20');
    if position('then 200 else 20' in d) > 0 or position('then 80 else 20' in d) = 0 then
      raise exception 'Pro allowance not updated in %', f;
    end if;
    execute d;
  end loop;
end
$mig$;
