-- One-time import for the restored BMTC project only. Run on an empty bmtc schema.
BEGIN;
INSERT INTO bmtc.routes (route_code,route_name,is_active,source_name,created_at) SELECT route_code,route_name,is_active,source_name,created_at FROM public.routes;
INSERT INTO bmtc.stops (stop_id,stop_name,created_at) SELECT stop_id,stop_name,created_at FROM public.stops;
INSERT INTO bmtc.route_directions SELECT * FROM public.route_directions;
INSERT INTO bmtc.route_stops (route_direction_id,stop_id,sequence_number,distance_from_previous_km) SELECT route_direction_id,stop_id,sequence_number,distance_from_previous_km FROM public.route_stops;
INSERT INTO bmtc.fare_schedules SELECT * FROM public.fare_schedules;
INSERT INTO bmtc.fare_rates SELECT * FROM public.fare_rates;
SELECT setval(pg_get_serial_sequence('bmtc.stops','stop_id'),max(stop_id)) FROM bmtc.stops;
SELECT setval(pg_get_serial_sequence('bmtc.route_directions','route_direction_id'),max(route_direction_id)) FROM bmtc.route_directions;
SELECT setval(pg_get_serial_sequence('bmtc.fare_schedules','fare_schedule_id'),max(fare_schedule_id)) FROM bmtc.fare_schedules;
COMMIT;
