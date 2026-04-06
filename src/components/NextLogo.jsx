export default function NextLogo({ size = "md", className = "" }) {
  const sizes = { sm: "h-6", md: "h-8", lg: "h-10", xl: "h-14", "2xl": "h-20", hero: "h-36", footer: "h-24" };

  return (
    <img
      src="https://media.base44.com/images/public/user_690cfd9a8607d47dffe143cc/0694b97ad_GRUPOFLOWSS-LOGOTIPO1.png"
      alt="Next Agência"
      className={`${sizes[size] || sizes.md} w-auto object-contain ${className}`}
      style={{ mixBlendMode: "normal" }}
    />
  );
}
