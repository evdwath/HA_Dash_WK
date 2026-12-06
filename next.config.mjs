/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['mysql2', 'bcryptjs', 'pdfkit', 'exceljs', 'web-push'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
