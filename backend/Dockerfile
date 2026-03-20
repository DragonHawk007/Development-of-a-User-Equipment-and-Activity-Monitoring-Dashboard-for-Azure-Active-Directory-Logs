# ใช้ Official Image ของ Playwright ที่มี OS Dependencies มาให้ครบแล้ว
FROM mcr.microsoft.com/playwright/python:v1.41.0-jammy

# ตั้ง Folder ทำงาน
WORKDIR /app

# Copy ไฟล์ dependency และติดตั้ง
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# ติดตั้ง Browser ของ Playwright
RUN playwright install chromium

# Copy โค้ดทั้งหมดเข้า Container
COPY . .

# เปิด Port 8000 และรัน FastAPI
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]