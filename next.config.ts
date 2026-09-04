/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export', // Enforces client-side Static Site Generation (SSG)
  images: {
    unoptimized: true, // Required for static HTML export
  },
};

export default nextConfig;