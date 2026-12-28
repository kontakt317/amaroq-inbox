/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // Sørger for at vidensbase og tone kommer med på Vercel
    outputFileTracingIncludes: { "/api/**/*": ["./content/**/*"] },
  },
};

module.exports = nextConfig;
