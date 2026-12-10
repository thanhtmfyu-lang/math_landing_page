-- TẠM (10/12, anh Thành giao): đặt lại PIN đúng 1 hồ sơ chính (đang học, khớp SĐT đăng nhập, đang có PIN). Không động hồ sơ trùng.
-- Giống action pin_reset: xóa PIN + thu hồi phiên; lần sau em vào bằng đúng SĐT, web hỏi tạo PIN mới. Không ghi SĐT/PIN trong tệp.
do $$
declare h text:='$2a$12$XCM.94WlBM.NVAUaZur12eRdhKYB20cUzrtVXg5VuLMOtfgmQ0PUy'; sid uuid; n_cand int; n_pin int;
begin
 create temp table c on commit drop as select s.id, exists(select 1 from mtm_hw_private.student_pins pp where pp.student_id=s.id) co_pin
  from mtm_hw_private.students s where s.active and lower(s.full_name) like '%anh'
   and exists(select 1 from (select s.student_phone p union all select s.parent_phone union all select e.phone from mtm_hw_private.student_extra_phones e where e.student_id=s.id) x
              where x.p is not null and extensions.crypt(mtm_hw_private.btvn_phone2(x.p),h)=h);
 select count(*), count(*) filter (where co_pin) into n_cand,n_pin from c;
 if n_cand=1 then select id into sid from c;
 elsif n_pin=1 then select id into sid from c where co_pin;
 else raise exception 'KQ khong-ro-ho-so khop_sdt=% co_pin=%',n_cand,n_pin; end if;
 delete from mtm_hw_private.student_pins where student_id=sid;
 update mtm_hw_private.btvn_identity_sessions set revoked_at=clock_timestamp() where student_id=sid and revoked_at is null;
 if exists(select 1 from mtm_hw_private.student_pins where student_id=sid) then raise exception 'KQ xoa-pin-that-bai'; end if;
end$$;
