const localUrl = "http://localhost:5173";
const netlifyUrl = "https://uni-pos26.netlify.app";

export function getAppUrl() {
  return (
    process.env.APP_URL ||
    process.env.URL ||
    (process.env.NODE_ENV === "production" ? netlifyUrl : localUrl)
  );
}
