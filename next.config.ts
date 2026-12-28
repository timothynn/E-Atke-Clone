export default { devIndicators: false, turbopack: { root: process.cwd() },
  poweredByHeader:false,
  async headers(){return [{source:'/:path*',headers:[
    {key:'X-Content-Type-Options',value:'nosniff'},
    {key:'Referrer-Policy',value:'no-referrer'},
    {key:'X-Frame-Options',value:'SAMEORIGIN'},
    {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'},
    {key:'Content-Security-Policy',value:"base-uri 'self'; frame-ancestors 'self'; object-src 'self'; form-action 'self'"}
  ]}]}
};
