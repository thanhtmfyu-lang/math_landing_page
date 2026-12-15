// Thử đường học sinh thật cho đề làm tại lớp (chạy trong GitHub Actions, Node 22): đăng nhập BTVN bằng tài khoản thử is_test
// (PIN mới do workflow sinh ngẫu nhiên, không in) → danh mục phòng thi thấy đề mở → mở đề → nộp → có điểm thang 10.
// Chỉ in ĐẠT/LỖI từng bước, không in đề, đáp án, PIN hay phiên. Mã thoát 1 khi có bước lỗi.
let GOC = process.env.MTM_WEB_GOC || 'https://minhthanhmath.vn';
// Máy chủ chỉ nhận POST có Origin đúng tên miền đang phục vụ; tên miền chính có thể chuyển hướng (www), nên lấy gốc sau chuyển hướng.
try { GOC = new URL((await fetch(GOC + '/phong-thi-thu', {redirect: 'follow', signal: AbortSignal.timeout(20000)})).url).origin; } catch { /* giữ gốc cũ */ }
console.log('Gốc web: ' + GOC);
const PIN = process.env.QA_PIN || '';
const THU = [
  {ten: 'QA Thử 2K10', sdt: '0000000092', lop: '2K10 9+', de: 'tai-lop-15p-lop11'},
  {ten: 'QA Thử 2K11', sdt: '0000000093', lop: '2K11 9+', de: 'tai-lop-15p-lop10'},
];
if (!/^[0-9]{6}$/.test(PIN)) { console.log('LỖI: thiếu QA_PIN 6 số'); process.exit(1); }
let loi = 0;
const ghi = (ok, buoc, them = '') => { if (!ok) loi = 1; console.log(`${ok ? 'ĐẠT' : 'LỖI'} | ${buoc}${them ? ' | ' + them : ''}`); };
async function goi(path, body, cookie) {
  const res = await fetch(GOC + path, {redirect: 'manual', method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(20000),
    headers: {'content-type': 'application/json', 'user-agent': 'mtm-thu-thi-tai-lop', origin: GOC, ...(cookie ? {cookie} : {})}, ...(body ? {body: JSON.stringify(body)} : {})});
  let json = null; try { json = await res.json(); } catch { /* không phải JSON */ }
  const set = res.headers.getSetCookie?.() ?? [];
  return {status: res.status, json, set, noi: res.headers.get('location') || ''};
}
const tom = (j) => String(j?.message ?? j?.error ?? '').slice(0, 160);
for (const t of THU) {
  const k = t.lop + ' / ' + t.de;
  try {
    let r = await goi('/api/btvn', {action: 'login', gate: {fullName: t.ten, phone: t.sdt, className: t.lop, newPin: PIN}});
    if (r.status === 428) r = await goi('/api/btvn', {action: 'login', gate: {fullName: t.ten, phone: t.sdt, className: t.lop, pin: PIN}});
    const cookie = r.set.map(c => c.split(';')[0]).filter(c => /=./.test(c)).join('; ');
    ghi(r.status === 200 && !!cookie, k + ' · 1 đăng nhập BTVN', r.status === 200 ? '' : 'HTTP ' + r.status + ' ' + tom(r.json) + (r.noi ? ' → ' + r.noi : ''));
    if (r.status !== 200 || !cookie) continue;
    const dm = await goi('/api/phong-thi', null, cookie);
    const the = dm.json?.de?.find?.(d => d.id === t.de);
    ghi(dm.status === 200 && !!the, k + ' · 2 danh mục có đề', the ? '' : 'HTTP ' + dm.status);
    ghi(!!the?.quyen?.mo, k + ' · 3 nhận ra học sinh MTM, đề mở', the?.quyen?.mo ? '' : 'quyen=' + JSON.stringify(the?.quyen ?? null));
    const mo = await goi('/api/phong-thi', {action: 'mo', de: t.de}, cookie);
    const soCau = mo.json?.de?.cau?.length ?? 0;
    ghi(mo.status === 200 && !!mo.json?.ve && soCau === 10, k + ' · 4 mở đề', mo.status === 200 ? soCau + ' câu, ' + (mo.json?.de?.thoiGian ?? '?') + ' phút' : 'HTTP ' + mo.status + ' ' + tom(mo.json));
    if (mo.status !== 200) continue;
    const nop = await goi('/api/phong-thi', {action: 'nop', de: t.de, ve: mo.json.ve, traLoi: {}, thoiGian: {}}, cookie);
    const kq = nop.json?.ketQua;
    ghi(nop.status === 200 && kq?.thangDiem === 10 && kq?.tong === 10, k + ' · 5 nộp bài, chấm thang 10', nop.status === 200 ? 'thang ' + kq?.thangDiem + ', ' + kq?.tong + ' câu' : 'HTTP ' + nop.status + ' ' + tom(nop.json));
    await goi('/api/btvn', {action: 'logout'}, cookie);
  } catch (e) { ghi(false, k, String(e?.cause?.code || e?.name || e)); }
}
// Góc phụ huynh: ghép con bằng tài khoản thử, đặt PIN, đăng xuất, đăng nhập lại bằng SĐT + PIN, 1 lần PIN sai.
// Danh sách con đọc bản *_real100 (lọc is_test) nên con thử KHÔNG hiện là đúng thiết kế; chỉ kiểm đường đăng nhập.
{
  const t = THU[0], k = 'Góc phụ huynh';
  try {
    let r = await goi('/api/btvn', {ph: 'link', parentPhone: t.sdt, childName: t.ten, childPhone: t.sdt, className: t.lop, newPin: PIN});
    if (r.status === 428) r = await goi('/api/btvn', {ph: 'link', parentPhone: t.sdt, childName: t.ten, childPhone: t.sdt, className: t.lop, pin: PIN});
    let cookie = r.set.map(c => c.split(';')[0]).filter(c => /=./.test(c)).join('; ');
    ghi(r.status === 200 && !!cookie, k + ' · 1 lần đầu ghép con + tạo PIN', r.status === 200 ? '' : 'HTTP ' + r.status + ' ' + tom(r.json));
    if (cookie) await goi('/api/btvn', {ph: 'logout'}, cookie);
    r = await goi('/api/btvn', {ph: 'login', parentPhone: t.sdt, pin: PIN});
    cookie = r.set.map(c => c.split(';')[0]).filter(c => /=./.test(c)).join('; ');
    ghi(r.status === 200 && !!cookie, k + ' · 2 đăng nhập lại bằng SĐT + PIN', r.status === 200 ? '' : 'HTTP ' + r.status + ' ' + tom(r.json));
    if (cookie) {
      const c = await goi('/api/btvn', {ph: 'children'}, cookie);
      ghi(c.status === 200, k + ' · 3 mở danh sách con', 'HTTP ' + c.status + ', ' + (Array.isArray(c.json?.children) ? c.json.children.length + ' con hiện (con thử bị lọc khỏi báo cáo là đúng)' : tom(c.json)));
      await goi('/api/btvn', {ph: 'logout'}, cookie);
    }
    const sai = String((Number(PIN) + 1) % 1000000).padStart(6, '0');
    r = await goi('/api/btvn', {ph: 'login', parentPhone: t.sdt, pin: sai});
    ghi(r.status === 401 && /PIN|chưa đúng/.test(tom(r.json)), k + ' · 4 PIN sai báo lỗi rõ', 'HTTP ' + r.status + ' "' + tom(r.json) + '"');
  } catch (e) { ghi(false, k, String(e?.cause?.code || e?.name || e)); }
}
process.exit(loi);
