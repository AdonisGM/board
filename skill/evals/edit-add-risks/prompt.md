---
tags: [skill-creator]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Thêm vào board kiến trúc này một khu vực "Rủi ro" ở bên phải, gồm 3 giấy nhớ: API Gateway là điểm lỗi duy nhất; Postgres chưa có bản sao; token đăng nhập không có hạn. Nối một mũi tên nét đứt từ API Gateway sang khu vực Rủi ro. Giữ nguyên mọi thứ khác, trả lại file .board.

Input files: architecture.board
