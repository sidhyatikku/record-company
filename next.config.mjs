/** @type {import('next').NextConfig} */
const nextConfig = {
  // Fully static build (`out/`) for GitHub Pages. Every route must be prerenderable: no
  // server-only Route Handlers, middleware, or request-time data.
  output: 'export',
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
}

export default nextConfig
