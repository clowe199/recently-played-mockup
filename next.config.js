/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  // Covers are shown straight from where they live, already at the size the
  // page draws them. Passing them through this server's image resizer meant
  // allowing every host, which let anyone use it to fetch pictures.
  images: { unoptimized: true },
}

module.exports = nextConfig
