import assert from 'node:assert/strict';
import {phongThiTiep} from '../src/native/exams/phong-thi-tiep';
assert.equal(phongThiTiep('?tiep='+encodeURIComponent('/phong-thi-thu?de=tai-lop-15p-lop11')),'/phong-thi-thu?de=tai-lop-15p-lop11');
assert.equal(phongThiTiep('?tiep=/phong-thi-thu'),'/phong-thi-thu');
assert.equal(phongThiTiep('?tiep='+encodeURIComponent('/phong-thi-thu?loai=hsa')),'/phong-thi-thu?loai=hsa');
for(const x of ['','?tiep=','?tiep=https://ac.com','?tiep=//evil.com/phong-thi-thu','?tiep=/phong-thi-thu-gia','?tiep=/btvn','?tiep='+encodeURIComponent('/phong-thi-thu?x=//evil.com'),'?tiep='+encodeURIComponent('/phong-thi-thu?a b')])
 assert.equal(phongThiTiep(x),null,x);
console.log('phong-thi-tiep: ok');
