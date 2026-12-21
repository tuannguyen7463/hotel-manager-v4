# Bản production để triển khai lên Railway (hoặc máy chủ Docker bất kỳ)
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --include=dev

COPY . .
RUN npm run build \
 && mkdir -p public/images/avatar public/images/product public/images/service \
 && cp -r public/images images-default

ENV NODE_ENV=production
# "Hôm nay" (nhận phòng, báo sự cố, dọn phòng) tính theo giờ Việt Nam
ENV TZ=Asia/Ho_Chi_Minh

# Khi gắn volume vào /app/public/images, volume ban đầu trống nên chép lại ảnh mẫu (không ghi đè ảnh đã có).
# Sau đó tạo/cập nhật bảng rồi mới chạy web.
CMD ["sh", "-c", "cp -rn images-default/. public/images/ && npx prisma migrate deploy && exec node dist/index.js"]
