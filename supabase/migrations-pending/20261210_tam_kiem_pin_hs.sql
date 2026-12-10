-- TẠM (10/12): chỉ đọc. Đếm hồ sơ khớp SĐT (so bằng bcrypt, không ghi SĐT) để chọn đúng hồ sơ chính trước khi đặt lại PIN. Luôn raise để không đổi gì.
do $$
declare h text:='$2a$12$XCM.94WlBM.NVAUaZur12eRdhKYB20cUzrtVXg5VuLMOtfgmQ0PUy'; n_cand int; n_pin int; n_ten int;
begin
 select count(*) into n_ten from mtm_hw_private.students s where s.active and lower(s.full_name) like '%anh';
 with c as (select s.id from mtm_hw_private.students s where s.active and lower(s.full_name) like '%anh'
   and exists(select 1 from (select s.student_phone p union all select s.parent_phone union all select e.phone from mtm_hw_private.student_extra_phones e where e.student_id=s.id) x
              where x.p is not null and extensions.crypt(mtm_hw_private.btvn_phone2(x.p),h)=h))
 select count(*), count(pp.student_id) into n_cand,n_pin from c left join mtm_hw_private.student_pins pp on pp.student_id=c.id;
 raise exception 'KQ ten_anh=% khop_sdt=% khop_co_pin=%',n_ten,n_cand,n_pin;
end$$;
