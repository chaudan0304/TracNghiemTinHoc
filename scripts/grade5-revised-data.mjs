import { readFile } from 'node:fs/promises';

const base = new URL('../lessons/', import.meta.url);
const make = (question, correct, a, b, c, explanation) => ({
  question, options: [correct, a, b, c].map(String), correctIndex: 0, explanation
});
const block = string => `[${string}]`;
const numbers = [2, 3, 4, 5, 6];
const sequence = [
  (n) => make(`Scratch chạy ${block(`đặt x thành ${n}`)} → ${block('thay đổi x một lượng 4')} → ${block('đặt x thành 1')}. X cuối cùng là bao nhiêu?`, 1, n + 4, 5, n + 5, 'Lệnh cuối đặt lại x bằng 1 sau khi hai lệnh đầu đã chạy.'),
  (n) => make(`Nhân vật bắt đầu ở x = 0, hướng 90°. Chạy ${block(`di chuyển ${n + 2} bước`)} → ${block('quay 180°')} → ${block('di chuyển 2 bước')}. Nhân vật dừng ở x nào?`, n, n + 4, n + 2, -n, 'Lệnh đầu đi sang phải, quay 180° rồi đi 2 bước sang trái.'),
  (n) => make(`Một nhân vật cần hiện ở x = ${n * 10} ngay khi cờ xanh được bấm, rồi nói “Xin chào” trong 2 giây. Từ trạng thái đang ẩn và x bất kì, thứ tự nào phù hợp?`, 'Đặt x → hiện → nói trong 2 giây', 'Hiện → nói trong 2 giây → đặt x', 'Nói trong 2 giây → đặt x → hiện', 'Hiện → đặt x → ẩn → nói trong 2 giây', 'Đặt vị trí khi nhân vật đang ẩn, sau đó hiện và nói tại đó.'),
  (n) => make(`Ở x = ${n}, nhân vật chạy ${block('thay đổi x một lượng 2')} → ${block('đặt x thành 10')} → ${block('thay đổi x một lượng −3')}. Cần đổi chỗ hai lệnh nào để x cuối bằng 12?`, 'Lệnh thứ nhất và thứ ba', 'Lệnh thứ nhất và thứ hai', 'Lệnh thứ hai và thứ ba', 'Không cần đổi chỗ', 'Đổi lệnh đầu và cuối để còn đặt x bằng 10 rồi tăng thêm 2.')
];
const loops = [
  n => make(`Nhân vật ở x = 0. Khối lặp ${n} lần chứa “thay đổi x một lượng 3”. Sau khối lặp có thêm lệnh tăng x thêm 2. X cuối bằng bao nhiêu?`, 3*n+2, (3+2)*n, 3*n, 3*(n+1)+2, 'Tăng 3 được lặp n lần; tăng 2 nằm ngoài nên chỉ thực hiện một lần.'),
  n => make(`Muốn hiện từ “Đi” đúng ${n} lần và từ “Dừng” đúng một lần sau cùng, nên ghép khối nào?`, `Lặp ${n} lần nói “Đi”, sau đó nói “Dừng”`, `Lặp ${n} lần, mỗi lần nói “Đi” rồi “Dừng”`, `Nói “Đi”, sau đó lặp ${n} lần nói “Dừng”`, `Lặp ${n-1} lần nói “Đi”, sau đó nói “Dừng”`, 'Chỉ thao tác nói “Đi” cần nằm trong lặp.'),
  n => make(`Lặp ${n} lần: chờ 1 giây, đổi trang phục. Nếu thêm “chờ 1 giây” sau khối lặp, tổng thời gian chờ là bao lâu?`, `${n+1} giây`, `${n} giây`, `${n*2+1} giây`, `${n+2} giây`, 'Lệnh chờ bên trong chạy mỗi vòng; lệnh bên ngoài chỉ chạy một lần.'),
  n => make(`Chương trình có lệnh lặp ${n} lần kèm lệnh lặp 3 lần ở bên trong. Lệnh “phát âm thanh” chỉ nằm trong vòng lặp trong cùng. Nó được gọi bao nhiêu lần?`, n*3,n+3,3,n*3+1,'Mỗi vòng ngoài thực hiện đủ 3 vòng trong.')
];
const drawing = [
  n => {
    const sides = [3, 4, 5, 6, 8][n - 2];
    const angle = 360 / sides;
    const wrongAngle = sides === 4 ? 180 : 180 - angle;
    const smallerAngle = sides === 3 ? 90 : angle / 2;
    return make(`Để bút quay tổng cộng đúng một vòng và vẽ đa giác đều ${sides} cạnh, em lặp ${sides} lần “đi 30 bước → quay bao nhiêu độ”?`,
      `${angle}°`, `${wrongAngle}°`, `${smallerAngle}°`, `${angle + 15}°`,
      `Góc quay mỗi cạnh bằng 360° chia cho ${sides}.`);
  },
  n => make(`Chương trình vẽ hình vuông bằng lặp 4 lần [đi ${n*10} bước → quay 90°]. Muốn cạnh dài hơn 10 bước mà vẫn là hình vuông, sửa thế nào?`,`Đổi bước thành ${n*10+10}, giữ 4 lần và 90°`,`Đổi thành 5 lần, giữ ${n*10} bước và 90°`,`Đổi góc thành 100°, giữ 4 lần và ${n*10} bước`,`Thêm một lần đi ${n*10+10} bước sau vòng lặp`,'Độ dài cạnh nằm trong lệnh di chuyển; góc quay và số cạnh giữ nguyên.'),
  n => make(`Bút đang ở x = 0 hướng phải. Có lệnh “đặt bút”, lặp ${n} lần [đi 8 bước] rồi “nhấc bút” và đi 5 bước. Nét vẽ dài bao nhiêu?`, 8*n,8*n+5,8*(n-1)+5,8*n+5*n,'Phần di chuyển sau khi nhấc bút không để lại nét.'),
  n => make(`Em muốn có ${n} nét rời, mỗi nét 6 bước và giữa hai nét có khoảng trống 2 bước. Khối lặp nên chứa gì?`,'Đặt bút → đi 6 → nhấc bút → đi 2','Đặt bút → đi 8 → nhấc bút','Đặt bút → đi 6 → đi 2 → nhấc bút','Nhấc bút → đi 6 → đặt bút → đi 2','Phải nhấc bút trước khi đi qua phần khoảng trống.')
];
const branching = [
  n => make(`Điểm hiện tại là ${n}. Điều kiện là “điểm > ${n}”. Nhánh Đúng nói “Qua”, nhánh Sai nói “Thử lại”. Kết quả nào?`,'Thử lại','Qua','Nói Qua rồi Thử lại','Không chạy nhánh nào','Bằng ngưỡng không thỏa điều kiện lớn hơn nghiêm ngặt.'),
  n => make(`Nếu x > ${n} thì tăng điểm 2; nếu không thì tăng 1. Với x = ${n-1} và điểm ban đầu 5, điểm cuối là bao nhiêu?`,6,7,8,5,'Điều kiện sai nên chỉ nhánh tăng 1 được thực hiện.'),
  n => make(`Nhân vật có ${n} điểm và đang không chạm cạnh. Chương trình “nếu chạm cạnh thì giảm 1 điểm”, sau khối nếu luôn tăng 2 điểm. Điểm cuối bằng bao nhiêu?`,n+2,n+1,n,n-1,'Không chạm cạnh nên bỏ qua lệnh giảm; lệnh tăng 2 ngoài khối vẫn chạy.'),
  n => make(`Muốn chỉ phát tín hiệu khi vừa chạm vạch đích vừa có ít nhất ${n} điểm. Điều kiện nào đúng?`,`chạm đích VÀ điểm ≥ ${n}`,`chạm đích HOẶC điểm ≥ ${n}`,`chạm đích VÀ điểm > ${n}`,`không chạm đích VÀ điểm ≥ ${n}`,'Cả hai yêu cầu phải đúng và điểm bằng ngưỡng vẫn được tính.')
];
const variables = [
  n => make(`Biến Điểm có giá trị ${n}. Nhân vật chạy “thay đổi Điểm một lượng 4”, sau đó “đặt Điểm thành 2”. Máy ghi Điểm bằng bao nhiêu?`,2,n+4,4,n+6,'Đặt thành 2 ghi đè giá trị sau lần cộng.'),
  n => make(`Mỗi ván có ${n} điểm từ ván trước đang nằm trong biến. Để bấm cờ xanh luôn bắt đầu ở 0, cần lệnh nào ở đầu?`,'Đặt Điểm thành 0','Thay đổi Điểm một lượng 0',`Thay đổi Điểm một lượng ${n}`,'Ẩn biến Điểm','Chỉ lệnh đặt giá trị mới đưa điểm về 0 bất kể ván trước.'),
  n => make(`Biến Mạng có ${n+3}. Mỗi lần chạm vật cản giảm 1 mạng. Sau 2 lần chạm, em nhận thêm 1 mạng. Biến Mạng bằng bao nhiêu?`,n+2,n+1,n+4,n+6,'Trừ hai lần, rồi cộng một lần.'),
  n => make(`Biến Điểm = ${n}, biến PhầnThưởng = 3. Lệnh đặt Điểm bằng (Điểm + PhầnThưởng) chạy một lần. Cặp giá trị (Điểm, PhầnThưởng) sau đó là gì?`,`(${n+3}, 3)`,`(${n}, ${n+3})`,`(${n+3}, ${n+3})`,`(${n}, 3)`,'Phép tính đọc hai biến nhưng chỉ gán lại biến Điểm.')
];
const expressions = [
  n => make(`Scratch tính ${n} + (3 × 2) bằng cách lồng khối nhân trong khối cộng. Kết quả là gì?`,n+6,(n+3)*2,n+5,(n+2)*3,'Khối lồng 3 × 2 cho 6 rồi mới cộng với số bên ngoài.'),
  n => make(`Biến Điểm = ${n}. Khối “(Điểm + 1) > ${n+1}” cho kết quả gì?`,'Sai, vì hai vế bằng nhau','Đúng, vì Điểm đã tăng 1','Đúng, vì hai vế đều là số','Sai, vì vế trái nhỏ hơn vế phải','Khối cộng chỉ tạo giá trị để so sánh. Hai vế bằng nhau nên dấu > cho Sai.'),
  n => make(`Nhóm dùng biểu thức (10 − ${n}) × 2. Kết quả nào đúng?`,(10-n)*2,10-n*2,10-(n-2),20-n,'Phép trừ bên trong ngoặc tính trước rồi mới nhân với 2.'),
  n => make(`Với a = ${n}, cần điều kiện kiểm tra “a nằm từ ${n} đến ${n+3}, tính cả hai đầu”. Biểu thức nào phù hợp?`,`(a ≥ ${n}) VÀ (a ≤ ${n+3})`,`(a > ${n}) VÀ (a < ${n+3})`,`(a ≥ ${n}) HOẶC (a ≤ ${n+3})`,`(a ≤ ${n}) VÀ (a ≥ ${n+3})`,'Dùng VÀ để thỏa hai giới hạn cùng lúc, còn ≥ và ≤ giữ cả hai đầu.')
];
const storyNames = ['Mèo','Thỏ','Robot','Gấu','Cá'];
const stories = [
  n => make(`Kịch bản: ${storyNames[n-2]} chào, xong mới có hướng dẫn. Bạn đặt cả hai lời nói ngay khi bấm cờ xanh. Sửa gì để thứ tự đáng tin cậy?`,'Khi chào xong, gửi thông báo để bắt đầu đoạn hướng dẫn','Giữ hai lời nói chạy đồng thời','Đặt nhân vật hướng dẫn xuất hiện trước khi chào','Tăng kích thước chữ của lời hướng dẫn','Thông báo gắn đoạn sau với lúc hành động trước kết thúc.'),
  n => make(`Trò chơi của ${storyNames[n-2]} thắng với ít nhất ${n+3} điểm. Ca thử nào dễ phát hiện lỗi viết “>” thay cho “≥”?`, `Điểm đúng bằng ${n+3}`,`Điểm bằng ${n+2}`,`Điểm bằng ${n+4}`, 'Chỉ chạy với điểm bằng 0','Hai toán tử chỉ khác nhau khi điểm đúng bằng ngưỡng.'),
  n => make(`Trong kịch bản, ${storyNames[n-2]} bước ${n} lần, mỗi lần sau tiếng trống. Cách kiểm tra nào phát hiện bị thừa hoặc thiếu lượt?`,`Chạy từ đầu, đối chiếu số tiếng trống và số lần bước với ${n}`, 'Chỉ xem vị trí ở cuối dự án','Chỉ nghe tiếng trống đầu tiên','Đổi trang phục nhân vật rồi đoán số lượt','Đếm cả hai hành động kiểm tra được số lần và việc ghép đúng từng lượt.'),
  n => make(`Sau khi chơi một ván, ${storyNames[n-2]} ở vị trí cuối ván và điểm đang là ${n}. Kịch bản muốn mỗi ván bắt đầu giống nhau. Cần bổ sung gì?`,'Đặt lại vị trí xuất phát và điểm khi bấm cờ xanh','Chỉ đổi hình nền khi bấm cờ xanh','Đặt lại điểm ở giữa ván và giữ nguyên vị trí cũ','Chỉ đặt vị trí khi đã thắng','Khởi tạo đủ trạng thái giúp chơi lại không mang dữ liệu ván trước.')
];

function programmingSet(families) {
  return numbers.flatMap(number => families.map(family => family(number)));
}

export async function grade5Revisions() {
  const source = await readFile(new URL('grade5-revised-bank.txt', base), 'utf8');
  const banks = new Map();
  let bank;
  for (const line of source.split(/\r?\n/).filter(Boolean)) {
    if (line.startsWith('[')) {
      bank = [];
      banks.set(line.slice(1, -1), bank);
    } else {
      const fields = line.split('|');
      if (fields.length !== 6) throw new Error(`Invalid question: ${line}`);
      bank.push(make(...fields));
    }
  }
  [sequence, loops, drawing, branching, variables, expressions, stories].forEach((families, index) => {
    banks.set(`lop-5-bai-${index + 10}`, programmingSet(families));
  });
  const mixedScratch = [sequence[1], loops[2], branching[2], variables[3]];
  banks.set('lop-5-lap-trinh-scratch-co-ban', mixedScratch.flatMap(family => [7,8,9,10,11].map(family)));
  const review = (ids, counts, offset) => ids.flatMap((id, i) =>
    Array.from({ length: counts[i] }, (_, j) => banks.get(`lop-5-bai-${id}`)[(offset + i * 3 + j * 7) % 20]));
  banks.set('lop-5-on-tap-hoc-ki-1', review([1,2,3,4,5,6,7,'8a'], [2,3,3,3,2,3,2,2], 4));
  banks.set('lop-5-on-tap-hoc-ki-2', review(['9a',10,11,12,13,14,15,16], [2,2,3,2,3,3,3,2], 7));
  const ids = JSON.parse(await readFile(new URL('index.json', base), 'utf8')).filter(id => id.startsWith('lop-5-'));
  return Promise.all(ids.map(async (id, lessonIndex) => {
    const original = JSON.parse(await readFile(new URL(`${id}.json`, base), 'utf8'));
    const questions = banks.get(id);
    if (questions?.length !== 20) throw new Error(`Expected 20 questions for ${id}, received ${questions?.length}`);
    return {
      ...original, id: `${id}-v2`, grade: 5, replacesLessonId: id,
      lessonTitle: `${original.lessonTitle} (Bộ mới)`,
      questions: questions.map((question, index) => {
        const correctIndex = (index * 3 + lessonIndex) % 4;
        const options = question.options.slice(1);
        options.splice(correctIndex, 0, question.options[0]);
        return { ...question, options, correctIndex };
      })
    };
  }));
}
