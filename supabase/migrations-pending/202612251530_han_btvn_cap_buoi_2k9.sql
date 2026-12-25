-- 25/12/2026: hạn BTVN theo LỊCH HẠN CỐ ĐỊNH anh Thành chốt 10–11/11 (thắng luật "cùng thứ tuần sau" 28/10).
-- Lỗi gốc: migration 20261029_1215 đổi 2K9 9+/8+ sang "cùng thứ tuần sau" và 2K9 XPT T3→T3, T5→T5; ngày 11/11 anh chốt
--   lại lịch cố định nhưng hàm mtm_hw_private.btvn_planned_due không được sửa theo, nên mọi BTVN 2K9 đăng sau đó tự lấy
--   hạn sai (vd bài T6 25/12 của 2K9 9+ ra hạn T6 01/01 thay vì T2 28/12).
-- Luật đúng (server/btvn/class-rules.json cùng PR):
--   * 2K9 9+ (T2, T4, T6) / 2K9 8+ (T3, T5, T7) học cặp buổi: bài cặp T2/T3 → hạn T4 (9+) / T5 (8+) cùng tuần;
--     bài cặp T4/T5 → hạn T6 / T7 cùng tuần; bài cặp T6/T7 → hạn T2 / T3 tuần sau.
--   * 2K9 XPT: T2 → T2 tuần sau; T3 → T5 cùng tuần; T5 → T3 tuần sau.
--   Giờ hạn vẫn = giờ vào ca − 30 phút.
-- Bước 1: chỉ thay 3 đoạn luật trong hằng cấu hình của hàm (mỗi đoạn phải xuất hiện đúng 1 lần), giữ thân hàm và quyền.
-- Bước 2: dời hạn các dòng btvn_work của 3 lớp trên CHƯA tới hạn, đang giữ đúng hạn tự tính theo luật cũ, sang hạn luật mới
--   nếu hạn mới chưa qua. Không đụng hạn ghi tay/gia hạn/hạn cổng GV (web-<uuid>), không đụng bài đã qua hạn, không đổi cờ muộn.
-- Chạy lại vô hại. Không có dữ liệu học sinh trong tệp.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $migration$
DECLARE
  fn constant regprocedure := 'mtm_hw_private.btvn_planned_due(text,date,integer,jsonb)'::regprocedure;
  src text; acl_before text; acl_after text; got timestamptz; t record; i int; n int; moved int;
  reps text[][] := array[
    array['"sourceLabel":"2K9 9+","days":{"1":1,"2":1,"3":3,"4":3,"5":5,"6":5}},"due":{"type":"map","days":{"1":{"weekday":1,"weeks":1},"2":{"weekday":1,"weeks":1},"3":{"weekday":3,"weeks":1},"4":{"weekday":3,"weeks":1},"5":{"weekday":5,"weeks":1},"6":{"weekday":5,"weeks":1}}}},"2K14"',
          '"sourceLabel":"2K9 9+","days":{"1":1,"2":1,"3":3,"4":3,"5":5,"6":5}},"due":{"type":"map","days":{"1":{"weekday":3,"weeks":0},"2":{"weekday":3,"weeks":0},"3":{"weekday":5,"weeks":0},"4":{"weekday":5,"weeks":0},"5":{"weekday":1,"weeks":1},"6":{"weekday":1,"weeks":1}}}},"2K14"'],
    array['"sourceLabel":"2K9 9+","days":{"1":1,"2":1,"3":3,"4":3,"5":5,"6":5}},"due":{"type":"map","days":{"1":{"weekday":2,"weeks":1},"2":{"weekday":2,"weeks":1},"3":{"weekday":4,"weeks":1},"4":{"weekday":4,"weeks":1},"5":{"weekday":6,"weeks":1},"6":{"weekday":6,"weeks":1}}}},"2K10 9+"',
          '"sourceLabel":"2K9 9+","days":{"1":1,"2":1,"3":3,"4":3,"5":5,"6":5}},"due":{"type":"map","days":{"1":{"weekday":4,"weeks":0},"2":{"weekday":4,"weeks":0},"3":{"weekday":6,"weeks":0},"4":{"weekday":6,"weeks":0},"5":{"weekday":2,"weeks":1},"6":{"weekday":2,"weeks":1}}}},"2K10 9+"'],
    array['"due":{"type":"map","days":{"1":{"weekday":1,"weeks":1},"2":{"weekday":2,"weeks":1},"4":{"weekday":4,"weeks":1}}}',
          '"due":{"type":"map","days":{"1":{"weekday":1,"weeks":1},"2":{"weekday":4,"weeks":0},"4":{"weekday":2,"weeks":1}}}']
  ];
BEGIN
  IF to_regprocedure('mtm_hw_private.btvn_auto_due_for(uuid,text)') IS NULL
     OR to_regprocedure('mtm_hw_private.btvn_lesson_day(jsonb,text)') IS NULL THEN
    RAISE EXCEPTION 'HAN_CAP_BUOI_NEEDS_106';
  END IF;
  src := pg_get_functiondef(fn);
  IF position('"2K9 XPT"' IN src) = 0 THEN RAISE EXCEPTION 'HAN_CAP_BUOI_NO_CONFIG'; END IF;

  -- Ảnh chụp hạn đang giữ đúng hạn tự tính (luật hiện hành của hàm) của bài còn mở, trước khi đổi luật.
  CREATE TEMP TABLE han_cap_buoi_cu ON COMMIT DROP AS
    SELECT w.student_id, w.lesson_code, w.expected_due_at AS old_due
    FROM mtm_hw_private.btvn_work w
    JOIN mtm_hw_private.students s ON s.id = w.student_id
    JOIN mtm_hw_private.classes c ON c.id = s.class_id
    JOIN mtm_hw_private.btvn_lessons l ON l.code = w.lesson_code
    WHERE c.label IN ('2K9 9+', '2K9 8+', '2K9 XPT') AND l.kind = 'btvn' AND l.active
      AND w.lesson_code !~ '^web-[0-9a-f]{32}$'
      AND w.expected_due_at > now()
      AND w.expected_due_at = mtm_hw_private.btvn_auto_due(c.label, mtm_hw_private.btvn_lesson_day(l.material, c.label));

  IF position(reps[1][2] IN src) > 0 AND position(reps[2][2] IN src) > 0 AND position(reps[3][2] IN src) > 0 THEN
    RAISE NOTICE 'HAN_CAP_BUOI da ap truoc do';
  ELSE
    FOR i IN 1..3 LOOP
      n := (length(src) - length(replace(src, reps[i][1], ''))) / length(reps[i][1]);
      IF n <> 1 THEN RAISE EXCEPTION 'HAN_CAP_BUOI_SNIPPET_% count %', i, n; END IF;
      src := replace(src, reps[i][1], reps[i][2]);
    END LOOP;
    SELECT coalesce(proacl::text, '') INTO acl_before FROM pg_proc WHERE oid = fn;
    EXECUTE src;
    SELECT coalesce(proacl::text, '') INTO acl_after FROM pg_proc WHERE oid = fn;
    IF acl_before IS DISTINCT FROM acl_after THEN RAISE EXCEPTION 'HAN_CAP_BUOI_ACL_CHANGED'; END IF;
  END IF;

  -- Kiểm luật mới (giờ VN, hạn = giờ vào − 30 phút).
  FOR t IN SELECT * FROM (VALUES
      ('2K9 9+',  date '2026-12-21', timestamptz '2026-12-23 17:00+07'),
      ('2K9 9+',  date '2026-12-23', timestamptz '2026-12-25 17:00+07'),
      ('2K9 9+',  date '2026-12-25', timestamptz '2026-12-28 17:00+07'),
      ('2K9 9+',  date '2026-12-26', timestamptz '2026-12-28 17:00+07'),
      ('2K9 8+',  date '2026-12-22', timestamptz '2026-12-24 17:00+07'),
      ('2K9 8+',  date '2026-12-21', timestamptz '2026-12-24 17:00+07'),
      ('2K9 8+',  date '2026-12-24', timestamptz '2026-12-26 17:00+07'),
      ('2K9 8+',  date '2026-12-26', timestamptz '2026-12-29 17:00+07'),
      ('2K9 8+',  date '2026-12-25', timestamptz '2026-12-29 17:00+07'),
      ('2K9 XPT', date '2026-12-21', timestamptz '2026-12-28 19:00+07'),
      ('2K9 XPT', date '2026-12-22', timestamptz '2026-12-24 19:00+07'),
      ('2K9 XPT', date '2026-12-24', timestamptz '2026-12-29 19:00+07'),
      ('2K11 8+', date '2026-10-21', timestamptz '2026-10-28 19:00+07')
    ) v(lbl, d, want) LOOP
    got := mtm_hw_private.btvn_planned_due(t.lbl, t.d);
    IF got IS DISTINCT FROM t.want THEN RAISE EXCEPTION 'HAN_CAP_BUOI_CHECK % % got % want %', t.lbl, t.d, got, t.want; END IF;
  END LOOP;

  UPDATE mtm_hw_private.btvn_work w SET expected_due_at = x.new_due
  FROM (SELECT h.*, mtm_hw_private.btvn_auto_due_for(h.student_id, h.lesson_code) AS new_due FROM han_cap_buoi_cu h) x
  WHERE w.student_id = x.student_id AND w.lesson_code = x.lesson_code AND w.expected_due_at = x.old_due
    AND x.new_due IS NOT NULL AND x.new_due IS DISTINCT FROM x.old_due AND x.new_due > now();
  GET DIAGNOSTICS moved = ROW_COUNT;
  RAISE NOTICE 'HAN_CAP_BUOI dong doi han: %', moved;
END
$migration$;
COMMIT;
