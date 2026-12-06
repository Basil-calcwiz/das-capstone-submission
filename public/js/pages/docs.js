if (window.Scalar && typeof window.Scalar.createApiReference === 'function') {
  window.Scalar.createApiReference('#app', {
    url: '/openapi.json',
    authentication: { preferredSecurityScheme: 'BearerAuth' },
  });
}
