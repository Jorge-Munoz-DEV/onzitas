begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('50000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'onboarding-a@test.local', '', now(), now(), now()),
  ('60000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'onboarding-b@test.local', '', now(), now(), now());

select ok(
  not has_function_privilege('anon', 'public.complete_professional_onboarding(text,text,text,text,integer,jsonb,jsonb)', 'execute'),
  'anonymous users cannot call the onboarding RPC'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '50000000-0000-4000-8000-000000000001', true);
select lives_ok(
  $$select * from public.complete_professional_onboarding(
    'Estudio Luna', 'Ana Luna', 'estudio-luna', 'barber', 30,
    '[
      {"dayOfWeek":0,"isWorking":false,"startTime":"09:00","endTime":"19:00","breakStart":null,"breakEnd":null},
      {"dayOfWeek":1,"isWorking":true,"startTime":"09:00","endTime":"19:00","breakStart":"13:00","breakEnd":"14:00"},
      {"dayOfWeek":2,"isWorking":true,"startTime":"09:00","endTime":"19:00","breakStart":"13:00","breakEnd":"14:00"},
      {"dayOfWeek":3,"isWorking":true,"startTime":"09:00","endTime":"19:00","breakStart":"13:00","breakEnd":"14:00"},
      {"dayOfWeek":4,"isWorking":true,"startTime":"09:00","endTime":"19:00","breakStart":"13:00","breakEnd":"14:00"},
      {"dayOfWeek":5,"isWorking":true,"startTime":"09:00","endTime":"19:00","breakStart":"13:00","breakEnd":"14:00"},
      {"dayOfWeek":6,"isWorking":true,"startTime":"09:00","endTime":"19:00","breakStart":"13:00","breakEnd":"14:00"}
    ]'::jsonb,
    '{"name":"Corte clásico","priceCop":25000,"durationMin":40}'::jsonb
  )$$,
  'authenticated professional can create the initial workspace atomically'
);
select is((select count(*)::integer from public.businesses), 1, 'owner can read the created business');
select is((select count(*)::integer from public.professionals), 1, 'owner can read the created professional');
select is((select session_target_min from public.professionals where business_id = (select id from public.businesses where slug = 'estudio-luna')), 30, 'onboarding stores the session target supplied for the vertical');
select is((select count(*)::integer from public.working_hours), 7, 'onboarding creates all seven weekly schedule rows');
select is((select count(*)::integer from public.working_hours where is_working), 6, 'default schedule works Monday through Saturday');
select is((select count(*)::integer from public.services where name = 'Corte clásico' and price_cop = 25000 and duration_min = 40), 1, 'onboarding creates the suggested service');
select is((select count(*)::integer from public.payment_methods), 5, 'onboarding seeds exactly five payment methods');
select ok((select is_onboarding_complete from public.businesses where slug = 'estudio-luna'), 'business is published only after all setup rows are created');
select is((select count(*)::integer from public.usage_events where event_type = 'onboarding_completed'), 1, 'onboarding milestone is recorded once');

select throws_ok(
  $$select * from public.complete_professional_onboarding(
    'Otro negocio', 'Ana Luna', 'otro-negocio', 'barber', 45, '[]'::jsonb,
    '{"name":"Servicio","priceCop":1,"durationMin":5}'::jsonb
  )$$,
  'P0001', 'onboarding_already_completed',
  'an authenticated user cannot create a second workspace'
);

select set_config('request.jwt.claim.sub', '60000000-0000-4000-8000-000000000002', true);
select throws_ok(
  $$select * from public.complete_professional_onboarding(
    'Negocio Invalido', 'Bea Sol', 'estudio-sol', 'barber', 0, '[]'::jsonb,
    '{"name":"Servicio","priceCop":1,"durationMin":5}'::jsonb
  )$$,
  '22023', 'invalid_session_target',
  'session target outside the valid range rejects onboarding'
);
select throws_ok(
  $$select * from public.complete_professional_onboarding(
    'Otro negocio', 'Bea Sol', 'estudio-luna', 'barber', 45, '[]'::jsonb,
    '{"name":"Servicio","priceCop":1,"durationMin":5}'::jsonb
  )$$,
  'P0001', 'slug_unavailable',
  'a slug collision rejects the entire workspace creation'
);
select is((select count(*)::integer from public.businesses), 0, 'failed setup leaves no partially created business');
reset role;

select * from finish();
rollback;
