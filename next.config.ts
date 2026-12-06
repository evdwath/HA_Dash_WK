import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['mysql2', 'bcryptjs', 'pdfkit', 'exceljs', 'web-push'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
