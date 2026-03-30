import { MessageCircle } from "lucide-react";

const WA_NUMBER = "5598991733625";

export default function WhatsAppFloat() {
  return (
    <a
      href={`https://wa.me/${WA_NUMBER}?text=Olá! Vim pelo site da NEXT e quero saber mais.`}
      target="_blank"
      rel="noopener noreferrer"
      className="fixed bottom-6 right-6 z-50 flex items-center gap-2 bg-green-500 hover:bg-green-400 text-white rounded-full px-4 py-3 shadow-2xl transition-all duration-300 hover:scale-105 group"
      aria-label="Falar no WhatsApp"
    >
      <MessageCircle className="w-5 h-5" />
      <span className="text-sm font-semibold hidden group-hover:inline transition-all">WhatsApp</span>
    </a>
  );
}