# Đấu Trường Tri Thức (Offline LAN & ArUco Edition)

Hệ thống trò chơi trắc nghiệm đối kháng trực tiếp theo mô hình **Rung Chuông Vàng** dành cho lớp học, chạy hoàn toàn **offline trên mạng Wi-Fi nội bộ (Router)** từ máy tính giáo viên.

Hỗ trợ 2 hình thức tham gia song song hoặc độc lập:
1. **Điện thoại học sinh (LAN WebSocket):** Học sinh kết nối Wi-Fi nội bộ, trả lời trực tiếp trên trình duyệt điện thoại, hỗ trợ thẻ quyền năng (*Lá chắn*, *Ngôi sao hy vọng*) và tự động khôi phục phiên nếu rớt mạng.
2. **Thẻ mã ArUco (Không cần điện thoại HS):** Giáo viên in thẻ ArUco phát cho học sinh; học sinh xoay thẻ theo 4 hướng ($A, B, C, D$) để camera trên máy giáo viên quét đồng loạt.

---

## Quy tắc trò chơi

### 1. Cách tính điểm
* **Độ chính xác:** Trả lời đúng $+100$ điểm, sai hoặc không trả lời $0$ điểm.
* **Điểm tốc độ (Chế độ Điện thoại):** Trả lời đúng càng nhanh được cộng thêm tối đa $+50$ điểm.
* **Chuỗi đúng (Streak):** Trả lời đúng liên tiếp từ câu thứ 3 trở lên được cộng thêm $+20$ điểm/câu.
* **Thẻ quyền năng (1 lần/trận):**
  * **Lá chắn (Shield):** Miễn bị Tạm dừng ở chặng hiện tại dù rơi vào top cuối (không áp dụng khi còn $\le 3$ người).
  * **Ngôi sao hy vọng (Star):** Đúng được nhân đôi điểm câu đó, sai bị trừ $50$ điểm.

### 2. Quy tắc Tạm dừng Top cuối (Lọc theo chặng)
* Sau mỗi chặng (mặc định 5 câu hỏi), giáo viên có quyền kích hoạt lệnh **Tạm dừng Top cuối** với tỉ lệ $X\%$ (mặc định $20\%$).
* Hệ thống xếp hạng các học sinh đang thi đấu (`ACTIVE`) theo thứ tự:
  1. Tổng điểm (`score`) tăng dần.
  2. Tổng thời gian trả lời đúng (`totalCorrectTimeMs`) giảm dần (ai trả lời nhanh hơn được ưu tiên giữ lại).
  3. Chuỗi đúng dài nhất (`maxStreak`) tăng dần.
* Học sinh bị tạm dừng (`PAUSED`) không bị ngắt kết nối mà chuyển sang chế độ **Khán giả tích cực**, tiếp tục trả lời để tích lũy `audienceScore` chờ cơ hội **Vòng Cứu Trợ (Hồi sinh)**.

### 3. Điều kiện chiến thắng
* Nếu sau một lượt Tạm dừng chỉ còn **duy nhất 1 người chơi `ACTIVE`**, người đó là **Quán quân**.
* Nếu hết bộ câu hỏi mà vẫn còn **nhiều hơn 1 người chơi `ACTIVE`**, **tất cả những người còn lại đều chiến thắng**.

---

## Cấu trúc thư mục

```text
dau-truong-tri-thuc/
├── public/
│   ├── host.html             # Giao diện điều khiển & trình chiếu của Giáo viên
│   ├── player.html           # Giao diện thi đấu trên điện thoại Học sinh
│   └── aruco-generator.html  # Công cụ tạo & in thẻ mã ArUco (A4) offline
├── questions/
│   └── sample-questions.json # Bộ câu hỏi mẫu
├── src/
│   ├── gameEngine.js         # State Machine, tính điểm, lọc top cuối, cứu trợ
│   └── wsServer.js           # WebSocket server thuần Node.js (RFC 6455, không cần npm install)
├── test/
│   └── engine.test.js        # Unit test cho toàn bộ quy tắc trò chơi
├── server.js                 # Entry point khởi chạy HTTP + WebSocket Server
├── package.json
└── README.md
```

---

## Hướng dẫn chạy nhanh (Không cần Internet)

Yêu cầu: Máy giáo viên đã cài **Node.js (>= 18)**. Không cần chạy `npm install`.

1. Kết nối máy giáo viên và điện thoại học sinh vào cùng một bộ định tuyến (Router Wi-Fi).
2. Chạy lệnh tại thư mục gốc của repo:
   ```bash
   node server.js
   ```
3. Mở trình duyệt trên máy giáo viên theo đường dẫn hiển thị trên terminal (ví dụ: `http://localhost:3000/host.html`).
4. Học sinh dùng điện thoại truy cập địa chỉ LAN hiển thị trên màn hình giáo viên (ví dụ: `http://192.168.1.100:3000/player.html`), hoặc giáo viên mở `aruco-generator.html` để in thẻ ArUco phát cho lớp.

### Chạy kiểm thử (Unit Tests)
```bash
node --test test/engine.test.js
```

---

## Hướng dẫn đẩy lên GitHub

```bash
git init
git add .
git commit -m "feat: khoi tao he thong Dau Truong Tri Thuc offline LAN & ArUco"
git branch -M main
git remote add origin https://github.com/<ten-tai-khoan>/dau-truong-tri-thuc.git
git push -u origin main
```
