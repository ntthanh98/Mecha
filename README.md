# An — Trợ lý AI Giọng nói 3D

Ứng dụng web trợ lý ảo cá nhân ưu tiên giọng nói tiếng Việt, tích hợp đồ họa cầu năng lượng 3D WebGL (Three.js), tự động phân luồng giữa **Gemini Live API** (trò chuyện giọng nói thời gian thực) và **Gemini REST API + Google Search Grounding** (tra cứu kiến thức, đọc báo), hỗ trợ chạy như ứng dụng độc lập (PWA) trên iPhone/Safari và máy tính.

## Tính năng nổi bật

* **Đồ họa 3D WebGL (Three.js):** Quả cầu trắc địa đa lớp, hai vòng con quay hồi chuyển và 320 hạt năng lượng phản hồi theo âm lượng giọng nói qua 5 trạng thái (`idle`, `listening`, `thinking`, `speaking`, `error`), có cơ chế tự động chuyển về Canvas 2D nếu trình duyệt không hỗ trợ WebGL.

* **Tự động phân luồng thông minh (không cần nút chuyển):**

  * *Trò chuyện / Tâm sự:* Tự động kết nối **Gemini Live API (`gemini-4-live`)** qua WebSocket để phản hồi giọng nói PCM 24kHz tự nhiên và hiển thị bản chép lời trực tiếp. Nếu kết nối Live gặp sự cố hoặc quá tải, hệ thống tự động lùi về REST + TTS.

  * *Đọc báo / Tra cứu kiến thức:* Dùng **Gemini REST (`gemini-3.8-flash`)** kèm `google_search` grounding để cập nhật thông tin mới.

  * *Thời tiết & Định vị tách riêng:* Hỏi vị trí dùng GPS trình duyệt kết hợp OpenStreetMap Nominatim; hỏi thời tiết dùng OpenWeatherMap API.

* **Hai chế độ micro linh hoạt:** Mặc định lắng nghe từ khóa đánh thức (`"An ơi"`), hoặc bấm nút **Mic** ở thanh đáy để bật chế độ nói trực tiếp không cần gọi tên.

* **Bộ nhớ & Học tập (`Brain` drawer):**

  * Tự động trích xuất thói quen, sở thích, niềm vui và mục tiêu sau mỗi cuộc trò chuyện.

  * Lưu nhật ký tóm tắt buổi trò chuyện.

  * Tab **Học tập:** Đọc nội dung từ file (`.txt`, `.md`, `.csv`, `.json`, `.html`), link bài viết công khai hoặc văn bản dán trực tiếp để AI ghi nhớ văn phong và kiến thức, hỗ trợ xuất/nhập file JSON.

## Cấu trúc thư mục

```
.
├── index.html             # Khung giao diện chính
├── manifest.webmanifest   # Cấu hình PWA cho iOS & Android
├── LICENSE                # Giấy phép mã nguồn mở MIT
├── README.md              # Tài liệu hướng dẫn và chính sách sử dụng
├── assets/
│   └── icon-180.png       # Biểu tượng ứng dụng cho màn hình chính iOS
├── css/
│   └── style.css          # Giao diện nền tối sci-fi và hiệu ứng
└── js/
    ├── config.js          # Hằng số, trạng thái mặc định và hàm tiện ích
    ├── sync.js            # Đồng bộ đám mây hai chiều qua Supabase REST API
    ├── visuals-3d.js      # Lõi 3D Three.js, hiệu ứng màu và sóng âm
    ├── audio-speech.js    # Nhận diện giọng nói (STT), ElevenLabs & Web Speech TTS
    ├── ai-services.js     # Bộ phân loại câu nói, Gemini Live WS, REST, Định vị & Thời tiết
    └── app.js             # Điều phối hội thoại, bộ nhớ, học tập và sự kiện UI

```

## Cài đặt & Triển khai

1. Tải toàn bộ mã nguồn về máy hoặc đẩy lên repository GitHub (không cần bước build hay cài `node_modules`).

2. Triển khai trực tiếp dưới dạng trang tĩnh trên **Vercel**, **GitHub Pages** hoặc **Cloudflare Pages** (bắt buộc chạy qua **HTTPS** để trình duyệt cấp quyền Micro và GPS).

3. Mở ứng dụng, nhấn biểu tượng **Cài đặt (bánh răng)** và nhập:

   * **Gemini API Key** (tạo tại Google AI Studio).

   * *(Tùy chọn)* **OpenWeatherMap API Key** để xem thời tiết.

   * *(Tùy chọn)* **ElevenLabs API Key & Voice ID** để đọc giọng nói tiếng Việt tự nhiên hơn khi dùng luồng REST.

## Đồng bộ đám mây (Supabase Cloud Sync)

1. Tạo project miễn phí tại [Supabase](https://supabase.com/), vào **SQL Editor** và chạy lệnh sau (hoặc bấm **Copy SQL** ngay trong phần Cài đặt của ứng dụng):
```sql
create table if not exists an_sync_profiles (
  sync_id text primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table an_sync_profiles enable row level security;
drop policy if exists "Allow anon sync" on an_sync_profiles;
create policy "Allow anon sync" on an_sync_profiles
  for all using (true) with check (true);
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.an_sync_profiles to anon, authenticated;
```
2. Vào **Project Settings -> API**, sao chép **Project URL** và **anon public key**.
3. Mở **Cài đặt** trên cả máy tính và iPhone -> dán vào mục **4. Đồng bộ đám mây**, đặt chung một **Mã đồng bộ bí mật** (ví dụ `thanh-an-2026`) rồi bấm **Đồng bộ ngay**.

## Chính sách Quyền riêng tư & Bảo mật

* **Lưu trữ cục bộ (Client-side only):** Toàn bộ API Key, lịch sử trò chuyện, thói quen và dữ liệu học tập được lưu trực tiếp trong `localStorage` trên trình duyệt của bạn. Ứng dụng không gửi hay lưu trữ dữ liệu cá nhân lên bất kỳ máy chủ trung gian nào của bên phát triển.

* **Kết nối trực tiếp tới nhà cung cấp:** Các yêu cầu được gửi thẳng từ trình duyệt của bạn tới API chính thức của Google Gemini, OpenWeatherMap, ElevenLabs và OpenStreetMap Nominatim (nếu bạn kích hoạt tính năng tương ứng).

* **Khuyến nghị khi triển khai công khai:** Vì đây là ứng dụng tĩnh thuần phía client, API Key bạn nhập chỉ dùng cho chính thiết bị của bạn. Nếu mở rộng cho nhiều người dùng truy cập chung, hãy bổ sung backend để cấp **Ephemeral Token** thay vì dùng khóa API trực tiếp trên trình duyệt.

## Bản quyền & Giấy phép

Dự án được phát hành theo giấy phép **MIT License** — xem chi tiết trong file [LICENSE](https://www.google.com/search?q=.%2FLICENSE).

### Ghi nhận thư viện bên thứ ba

* [Three.js](https://www.google.com/search?q=https%3A%2F%2Fthreejs.org%2F) (MIT License) — Đồ họa 3D WebGL.

* [Tailwind CSS](https://www.google.com/search?q=https%3A%2F%2Ftailwindcss.com%2F) (MIT License) — Hệ thống styling.

* [Lucide Icons](https://www.google.com/search?q=https%3A%2F%2Flucide.dev%2F) (ISC License) — Bộ biểu tượng giao diện.

* [OpenStreetMap Nominatim](https://www.google.com/search?q=https%3A%2F%2Fnominatim.org%2F) (ODbL) — Dịch vụ giải mã tọa độ địa chỉ.