# VideoPeek

**Xem nhanh video trong thư mục trên Windows, không cần cài codec. Miễn phí, mã nguồn mở.**

Mở được hầu hết định dạng video: ứng dụng mang sẵn ffmpeg bên trong. Mở nhiều thư mục cùng lúc (cả thư mục Google Drive), bấm vào video là phát ngay ở khung bên phải.

> *Fast video viewer for Windows folders: plays almost any format without codecs (bundled ffmpeg), subtitles, albums, convert & compress, join videos. Free and open source (MIT).*

![VideoPeek](docs/anh-man-hinh.webp)

## Tải về

- **[Tải bộ cài VideoPeek cho Windows](https://github.com/haivio/VideoPeek/releases/latest)** (Windows 10, 11 bản 64-bit)
- Trang giới thiệu, hướng dẫn: [genio.vn/ung-dung/videopeek](https://genio.vn/ung-dung/videopeek)

Ứng dụng tự báo khi có bản mới, bấm một lần là cập nhật.

## Tính năng

- Phát MP4, MOV, MKV, AVI, WMV, FLV, WebM, TS, MTS, M2TS, MPG, VOB, 3GP, M4V, MXF, RMVB… không cần cài codec.
- Phụ đề (SRT, ASS, phụ đề trong MKV), nhớ chỗ đang xem dở.
- Album: gom video từ nhiều thư mục, sắp xếp, phát liên tục toàn màn hình.
- Chụp khung hình thành ảnh.
- Chuyển đổi & nén video hàng loạt, dùng card đồ hoạ nếu có (NVIDIA, Intel, AMD).
- Ghép nhiều video thành một.
- Sao chép, chép tới thư mục khác, đưa vào Thùng rác.
- Giao diện tiếng Việt, sáng / tối.

## Cách phát

Ứng dụng hỏi chính máy đang chạy xem phát được gì (HEVC, AV1… tuỳ card đồ hoạ), rồi chọn cách nhanh nhất:

| Cách phát | Khi nào | ffmpeg làm gì |
|---|---|---|
| Phát trực tiếp | MP4/MOV/WebM mà máy giải mã được | Không chạy |
| Đổi vỏ | MKV, FLV, TS… có hình và tiếng phát được | Chép nguyên hình, tiếng sang MP4 |
| Chuyển tiếng | Hình phát được, tiếng thì không (AC-3, DTS, PCM…) | Chỉ chuyển tiếng sang AAC |
| Chuyển mã | Hình không phát được (MPEG-2, WMV, ProRes, MJPEG, HEVC trên máy cũ…) | Chuyển sang H.264, tối đa 1080p |

- Chuyển mã dùng card đồ hoạ nếu có (NVENC, Quick Sync, AMF); card lỗi giữa chừng thì tự chuyển sang CPU.
- Phát trực tiếp mà trình phát báo lỗi thì tự thử Đổi vỏ, rồi Chuyển mã.
- Video HDR (iPhone, flycam) được chuyển về màu thường khi chuyển mã.

File `.MOV` trùng tên với ảnh HEIC/JPG (đoạn Live Photo của iPhone) không được liệt kê, xem bằng [PhotoPeek](https://github.com/haivio/PhotoPeek).

## Build từ mã nguồn

Cần Node.js 20 trở lên.

```bash
npm install
npm start          # build tiến trình chính vào dist/ rồi chạy
npm run samples    # tạo bộ video mẫu nhiều định dạng vào ./samples
npx electron scripts/smoke.js samples   # tự phát thử từng video mẫu
npm run dist       # bộ cài Windows → release/VideoPeek-Setup-<version>.exe
```

Chạy với thư mục dữ liệu riêng: `set VIDEOPEEK_DATA=D:\tmp\videopeek-test && npm start`

Thư mục `shared/` là phần dùng chung giữa các ứng dụng Genio: tự cập nhật, nhớ cỡ cửa sổ, biểu tượng shortcut khi cài.

## Giấy phép

[MIT](LICENSE). ffmpeg đi kèm theo giấy phép riêng của ffmpeg. Một sản phẩm của [Genio](https://genio.vn).
