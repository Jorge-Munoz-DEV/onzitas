begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('73000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'schedule-owner@test.local', '', now(), now(), now()),
  ('74000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'schedule-other@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, is_onboarding_complete)
overriding system value values
  (984001, '55555555-eeee-4555-8555-555555555555', 'schedule-test', 'Agenda Propia', true),
  (984002, '66666666-ffff-4666-8666-666666666666', 'schedule-other', 'Agenda Ajena', true);

insert into public.professionals (id, business_id, user_id, display_name)
overriding system value values
  (994001, 984001, '73000000-0000-4000-8000-000000000001', 'Profesional Propio'),
  (994002, 984002, '74000000-0000-4000-8000-000000000002', 'Profesional Ajeno');

select ok(
  not has_function_privilege('anon', 'public.save_professional_working_hours(jsonb)', 'execute'),
  'anonymous users cannot save working hours'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '73000000-0000-4000-8000-000000000001', true);
select lives_ok(
  $$
  select public.save_professional_working_hours((
    select jsonb_agg(jsonb_build_object(
      'dayOfWeek', d,
      'isWorking', true,
      'startTime', '09:00',
      'endTime', '19:00',
      'breakStart', '13:00',
      'breakEnd', '14:00'
    ))
    from generate_series(0, 6) as d
  ))
  $$,
  'owner saves the seven weekly rows atomically'
);
select ok(
  (select start_time = '09:00'::time and end_time = '19:00'::time and break_start = '13:00'::time
   from public.working_hours where professional_id = 994001 and day_of_week = 1),
  'Monday keeps the submitted shift and break'
);
select throws_ok(
  $$
  select public.save_professional_working_hours((
    select jsonb_agg(jsonb_build_object(
      'dayOfWeek', d,
      'isWorking', true,
      'startTime', '09:00',
      'endTime', '19:00',
      'breakStart', case when d = 1 then '08:00' else '13:00' end,
      'breakEnd', case when d = 1 then '09:30' else '14:00' end
    ))
    from generate_series(0, 6) as d
  ))
  $$,
  '22023',
  'invalid_working_hours',
  'a break outside the shift is rejected'
);
select ok(
  (select start_time = '09:00'::time and break_start = '13:00'::time
   from public.working_hours where professional_id = 994001 and day_of_week = 1),
  'a rejected schedule leaves the previous rows untouched'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '74000000-0000-4000-8000-000000000002', true);
select lives_ok(
  $$
  select public.save_professional_working_hours((
    select jsonb_agg(jsonb_build_object(
      'dayOfWeek', d,
      'isWorking', true,
      'startTime', '08:00',
      'endTime', '17:00',
      'breakStart', null,
      'breakEnd', null
    ))
    from generate_series(0, 6) as d
  ))
  $$,
  'another professional saves their own schedule'
);
reset role;

select ok(
  (select start_time = '09:00'::time and end_time = '19:00'::time
   from public.working_hours where professional_id = 994001 and day_of_week = 1),
  'one professional cannot alter another business schedule'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '73000000-0000-4000-8000-000000000001', true);
select isnt(
  public.create_professional_time_off(now() - interval '1 hour', now() + interval '1 hour', '  Bloqueo de prueba  '),
  null,
  'owner creates a punctual block and receives its public uuid'
);
select ok(
  (select uuid is not null and reason = 'Bloqueo de prueba'
   from public.time_off where professional_id = 994001),
  'time_off row stores uuid and trimmed reason'
);
select throws_ok(
  $$select public.create_professional_time_off(now() - interval '30 minutes', now() + interval '30 minutes', 'Solape')$$,
  '23P01',
  'time_off_overlap',
  'overlapping blocks are rejected at the database level'
);
select throws_ok(
  $$select public.create_professional_time_off(now() + interval '1 hour', now(), 'Invertido')$$,
  '22023',
  'invalid_time_off_range',
  'a block ending before it starts is rejected'
);
reset role;

create temporary table schedule_test_ids as
  select uuid as block_uuid from public.time_off where professional_id = 994001;
grant select on schedule_test_ids to authenticated;

update public.working_hours
set is_working = true, start_time = '00:00'::time, end_time = '24:00'::time,
    break_start = null, break_end = null
where professional_id = 994001;

set local role anon;
select is(
  (public.get_public_business_live_context('schedule-test') ->> 'is_open_now')::boolean,
  false,
  'an active time_off block closes the public live status'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '74000000-0000-4000-8000-000000000002', true);
select throws_ok(
  $$select public.delete_professional_time_off((select block_uuid from schedule_test_ids))$$,
  'P0002',
  'time_off_not_found',
  'one professional cannot delete another business block'
);

select set_config('request.jwt.claim.sub', '73000000-0000-4000-8000-000000000001', true);
select lives_ok(
  $$select public.delete_professional_time_off((select block_uuid from schedule_test_ids))$$,
  'owner deletes their own block'
);
select is(
  (select count(*)::integer from public.time_off where professional_id = 994001),
  0,
  'deleted block is gone'
);
reset role;

set local role anon;
select is(
  (public.get_public_business_live_context('schedule-test') ->> 'is_open_now')::boolean,
  true,
  'the business is open again after removing the block'
);
reset role;

select * from finish();
rollback;
