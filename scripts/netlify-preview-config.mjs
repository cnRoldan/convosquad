// The same publishable client key already shipped in convosquad.com.
// No Supabase service-role key, secret key or user token belongs here.
const releasePreview = 'https://deploy-preview-84--convosquad.netlify.app';
const demo = {
  EXPO_PUBLIC_CHRONICLE_PREVIEW: '1',
  EXPO_PUBLIC_SUPABASE_URL: 'https://preview.invalid',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_preview_fixture',
};
const real = {
  EXPO_PUBLIC_CHRONICLE_PREVIEW: '',
  EXPO_PUBLIC_SUPABASE_URL: 'https://cirdgzlecufhcgkszbvt.supabase.co',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_q-wwHxArxk51viGifjxsOQ_YTIV6QhH',
};

export function netlifyPreviewEnvironment(env) {
  const trusted = env.NETLIFY === 'true'
    && env.CONTEXT === 'deploy-preview'
    && env.SITE_NAME === 'convosquad'
    && env.HEAD === 'release/1.1.3'
    && env.REVIEW_ID === '84'
    && env.DEPLOY_PRIME_URL === releasePreview;
  return { ...env, ...(trusted ? real : demo) };
}
