import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTiendaInfo } from '../hooks/useTiendaInfo'
import { useChat } from '../context/useChat'
import { useCart, claveLinea } from '../context/useCart'
import { useAuth } from '../context/useAuth'
import { CATEGORIAS } from '../lib/categorias'
import {
  ICON_BOT, ICON_USER, ICON_WA_FLOAT, ICON_CHAT_CLOSE, ICON_SEND_PLANE,
} from '../pages/catalogIcons'
import './FloatingActions.css'

const API_URL = import.meta.env.VITE_API_URL

const WA_POR_DEFECTO = 'https://wa.me/573138909118'

const SALUDO = '¡Hola! Soy Rusti, el asistente de Russitex. Cuéntame qué vas a confeccionar y te ayudo a elegir el material, o pregúntame por precios, envíos y horarios. 🧵'

const SUGERENCIAS = [
  '¿Qué forro uso para una chaqueta?',
  '¿Cuánto cuesta la entretela?',
  '¿Hacen envíos?',
]

function getTime() {
  return new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })
}

// Rutas internas que el bot puede enlazar. Debe coincidir con la lista de
// la guía del bot (russitex-backend/services/guiaWeb.js). Cualquier otra
// ruta o dirección externa se muestra como texto, sin enlace.
const RUTA_CHAT = new RegExp(
  '^/(?:catalogo(?:\\?cat=(?:' + CATEGORIAS.map((c) => c.key).join('|') + '))?' +
  '|producto/\\d+|carrito|checkout|login|mi-cuenta(?:/(?:pedidos|direcciones|detalles))?' +
  '|asesoria|contacto|preguntas-frecuentes|politica-de-envios|cambios-y-devoluciones)$'
)

// [texto](/ruta) → enlace solo si la ruta está en la lista; si no, queda el texto.
// Se aplica después de escapar el HTML, así el texto no puede traer etiquetas,
// y la ruta ya pasó la expresión regular (sin comillas ni espacios).
function enlazar(html) {
  return html.replace(/\[([^\]\n]{1,80})\]\(([^)\s]{1,120})\)/g, (_, texto, ruta) =>
    RUTA_CHAT.test(ruta) ? `<a href="${ruta}" data-ruta="${ruta}" class="msg-link">${texto}</a>` : texto)
}

// El bot responde en markdown ligero. Convertimos solo negrita, cursiva,
// viñetas, saltos y enlaces internos: nada que permita inyectar HTML arbitrario.
function formatearMensaje(texto) {
  // Por si el bot copia la anotación interna "[Tarjetas mostradas: ...]".
  return enlazar(String(texto).replace(/\s*\[Tarjetas mostradas:[^\]]*\]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;'))
    .replace(/\r\n/g, '\n')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
    .replace(/\n\s*[-•]\s+/g, '\n• ')
    .replace(/\n{2,}/g, '<br><br>')
    .replace(/\n/g, '<br>')
}

// Qué página está viendo el cliente, sacado de la URL. Solo tipo e id: el
// backend busca el nombre y el precio en el catálogo, así nadie puede meter
// texto inventado en el prompt del bot.
const PAGINAS = {
  '/': 'inicio', '/catalogo': 'catalogo', '/carrito': 'carrito', '/checkout': 'checkout',
  '/asesoria': 'asesoria', '/contacto': 'contacto', '/preguntas-frecuentes': 'faq',
}

function paginaActual({ pathname, search }) {
  const producto = pathname.match(/^\/producto\/([^/]+)/)
  if (producto) return { tipo: 'producto', productoId: decodeURIComponent(producto[1]) }
  if (pathname.startsWith('/mi-cuenta')) return { tipo: 'cuenta' }
  const tipo = PAGINAS[pathname] || 'otra'
  if (tipo === 'catalogo') {
    const categoria = new URLSearchParams(search).get('cat')
    if (categoria) return { tipo, categoria }
  }
  return { tipo }
}

const money = (n) => `$${Math.round(Number(n) || 0).toLocaleString('es-CO')}`

// Tarjeta de una propuesta de Rusti: qué, cuánto y el total, con el botón.
// Precio y total vienen del catálogo (los calculó el backend, no el modelo).
// tipo 'agregar' (o sin tipo, respuestas viejas) o 'cambiar' (cantidad nueva / quitar).
// `enCarrito`: para un cambio, si la línea sigue en el carrito (el cliente
// pudo quitarla a mano después de que Rusti propuso el cambio).
function TarjetaPropuesta({ propuesta, aplicada, enCarrito, onAplicar }) {
  const { producto, variante, cantidad, subtotal } = propuesta
  const esCambio = propuesta.tipo === 'cambiar'
  const quitar = esCambio && cantidad === 0
  // La unidad puede venir como "Metro" o "Por metro": se muestra "$10.000 por metro".
  const u = String(producto.unidad || '').trim().toLowerCase()
  const unidad = ` · ${money(producto.precio)}${u ? (u.startsWith('por ') ? ` ${u}` : ` por ${u}`) : ' c/u'}`

  let boton = 'Agregar al carrito', hecho = '✓ Agregado'
  if (quitar) { boton = 'Quitar del carrito'; hecho = '✓ Quitado' }
  else if (esCambio) { boton = 'Aplicar cambio'; hecho = '✓ Cambiado' }
  const perdida = esCambio && !aplicada && !enCarrito

  return (
    <div className="chat-propuesta">
      {producto.imagen && <img src={producto.imagen} alt="" className="chat-propuesta-img" />}
      <div className="chat-propuesta-info">
        <div className="chat-propuesta-nombre">{producto.nombre}{variante ? ` — ${variante.nombre}` : ''}</div>
        {quitar
          ? <div className="chat-propuesta-detalle">Quitar del carrito (tiene {propuesta.cantidadActual})</div>
          : <div className="chat-propuesta-detalle">
              Cantidad: {esCambio ? `${propuesta.cantidadActual} → ${cantidad}` : cantidad}{unidad}
            </div>}
        {!quitar && <div className="chat-propuesta-total">{esCambio ? 'Nuevo total' : 'Total'}: {money(subtotal)}</div>}
        <button type="button" className={`chat-propuesta-btn${quitar ? ' quitar' : ''}`} onClick={onAplicar} disabled={aplicada || perdida}>
          {aplicada ? hecho : perdida ? 'Ya no está en el carrito' : boton}
        </button>
      </div>
    </div>
  )
}

/**
 * Botones flotantes (asistente + WhatsApp) y panel de chat.
 * Se monta una sola vez en App.jsx, así aparece en todas las páginas
 * y el chat conserva la conversación al navegar entre rutas.
 */
export default function FloatingActions() {
  const navigate = useNavigate()
  const location = useLocation()
  const { items, agregar, cambiarCantidad, quitar } = useCart()
  // Tarjetas ya aplicadas ("<mensaje>-<tarjeta>"), para mostrar "✓ Agregado" / "✓ Cambiado".
  const [agregadas, setAgregadas] = useState(() => new Set())

  // ¿Sigue en el carrito la línea de esta propuesta? (producto + variante)
  const lineaDe = ({ producto, variante }) => claveLinea(producto.id, variante?.id)
  const estaEnCarrito = (p) => items.some((l) => l.clave === lineaDe(p))

  // Solo aquí cambia el carrito por algo que propuso el bot: cuando el cliente
  // toca el botón. Son las mismas funciones de la ficha y de la página del carrito.
  function aplicarPropuesta(clave, p) {
    if (agregadas.has(clave)) return
    if (p.tipo === 'cambiar') {
      if (!estaEnCarrito(p)) return
      if (p.cantidad === 0) quitar(lineaDe(p))
      else cambiarCantidad(lineaDe(p), p.cantidad)
    } else {
      agregar(p.producto, p.cantidad, p.variante)
    }
    setAgregadas((s) => new Set(s).add(clave))
  }
  const { token } = useAuth()
  const tienda = useTiendaInfo()
  const waLink = tienda.whatsapp_link || WA_POR_DEFECTO

  // El estado vive en ChatProvider para que otras páginas puedan abrirlo.
  const { abierto, cerrarChat, alternarChat } = useChat()
  const [mensajes, setMensajes] = useState([{ role: 'assistant', content: SALUDO, time: 'Ahora' }])
  const [entrada, setEntrada] = useState('')
  const [escribiendo, setEscribiendo] = useState(false)
  const [verSugerencias, setVerSugerencias] = useState(true)

  const mensajesRef = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => {
    if (mensajesRef.current) mensajesRef.current.scrollTop = mensajesRef.current.scrollHeight
  }, [mensajes, escribiendo])

  // Escape cierra el panel, igual que el mockup.
  useEffect(() => {
    if (!abierto) return
    function onKey(e) { if (e.key === 'Escape') cerrarChat() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [abierto, cerrarChat])

  // El cursor va al campo solo en computador: en celular eso abre el
  // teclado, que tapa casi todo el chat (las sugerencias incluidas).
  useEffect(() => {
    if (abierto && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      const t = setTimeout(() => inputRef.current?.focus(), 300)
      return () => clearTimeout(t)
    }
  }, [abierto])

  async function enviar(texto) {
    const valor = (texto ?? entrada).trim()
    if (!valor || escribiendo) return

    setEntrada('')
    setVerSugerencias(false)
    const historial = [...mensajes, { role: 'user', content: valor, time: getTime() }]
    setMensajes(historial)
    setEscribiendo(true)

    try {
      // Va contra nuestro backend, no contra la API del modelo: allí se arma
      // el prompt con los precios reales de Alegra y los datos de tienda_info.
      // Con el contexto el bot entiende "¿esto sirve para...?" o "¿cuánto
      // llevo?". Del carrito van solo ids, variante y cantidad (sin precios);
      // del cliente, solo el token de sesión: el backend averigua quién es.
      const res = await fetch(`${API_URL}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          // A las respuestas con tarjetas se les anota qué se mostró y si el
          // cliente lo agregó: así el bot no vuelve a proponer lo mismo.
          messages: historial.map(({ role, content, propuestas }, i) => ({
            role,
            content: propuestas?.length
              ? `${content}\n\n[Tarjetas mostradas: ${propuestas.map((p, j) => {
                const nombre = `${p.producto.nombre}${p.variante ? ` (${p.variante.nombre})` : ''}`
                const hecha = agregadas.has(`${i}-${j}`)
                if (p.tipo === 'cambiar') {
                  const que = p.cantidad === 0 ? `quitar ${nombre}` : `cambiar ${nombre} de ${p.cantidadActual} a ${p.cantidad}`
                  return `${que} — ${hecha ? 'el cliente lo aplicó' : 'el cliente no lo aplicó'}`
                }
                return `${p.cantidad} × ${nombre} — ${hecha ? 'el cliente la agregó al carrito' : 'el cliente no la agregó'}`
              }).join('; ')}]`
              : content,
          })),
          contexto: {
            pagina: paginaActual(location),
            carrito: items.map((i) => ({
              productoId: i.productoId, cantidad: i.cantidad, variante: i.variante?.nombre || null,
            })),
          },
        }),
      })
      const data = await res.json()
      if (!res.ok && data.error) {
        setMensajes((m) => [...m, { role: 'assistant', content: data.error, time: getTime() }])
        return
      }
      const respuesta = data.content?.[0]?.text || 'Lo siento, hubo un error. Intenta de nuevo.'
      // propuestas: tarjetas "Agregar al carrito" que validó el backend con el catálogo.
      const propuestas = Array.isArray(data.propuestas) ? data.propuestas : []
      setMensajes((m) => [...m, { role: 'assistant', content: respuesta, time: getTime(), propuestas }])
      // navegar: el cliente pidió ir a una página ("vamos a pagar"). El backend
      // ya validó la ruta; se revisa otra vez con la misma lista de los enlaces.
      if (typeof data.navegar === 'string' && RUTA_CHAT.test(data.navegar)) {
        navigate(data.navegar)
        // En el celular el chat tapa la página: se cierra, igual que al tocar un enlace.
        if (window.matchMedia('(max-width: 640px)').matches) cerrarChat()
      }
    } catch {
      setMensajes((m) => [...m, { role: 'assistant', content: 'Error de conexión. Por favor intenta de nuevo.', time: getTime() }])
    } finally {
      setEscribiendo(false)
    }
  }

  // Los enlaces del bot navegan dentro de la web (sin recargar la página).
  // En el celular el panel tapa la pantalla, así que se cierra para ver la página.
  function clicEnMensajes(e) {
    const a = e.target.closest('a[data-ruta]')
    if (!a) return
    e.preventDefault()
    navigate(a.dataset.ruta)
    if (window.matchMedia('(max-width: 640px)').matches) cerrarChat()
  }

  function irAlFormulario(e) {
    e.preventDefault()
    cerrarChat()
    navigate('/asesoria#solicitar')
  }

  return (
    <>
      <div className="fab-stack">
        <span className="fab-enter" style={{ animationDelay: '.15s' }}>
          <button
            type="button"
            className="fab-btn ic-asist"
            onClick={alternarChat}
            aria-label="Rusti, asistente de Russitex"
            aria-expanded={abierto}
          >
            <span dangerouslySetInnerHTML={{ __html: ICON_BOT }} />
            <span className="fab-tip">Rusti · al instante</span>
          </button>
        </span>
        <span className="fab-enter" style={{ animationDelay: '.3s' }}>
          <a className="fab-btn ic-wa" href={waLink} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp">
            <span dangerouslySetInnerHTML={{ __html: ICON_WA_FLOAT }} />
            <span className="fab-tip">WhatsApp · una persona</span>
          </a>
        </span>
      </div>

      <div className={`chat-panel ${abierto ? 'open' : ''}`} role="dialog" aria-label="Rusti, asistente de Russitex" aria-hidden={!abierto}>
        <div className="chat-header">
          <div className="chat-avatar" dangerouslySetInnerHTML={{ __html: ICON_BOT }} />
          <div className="chat-header-info">
            <h3>Rusti</h3>
            <p>Asistente de Russitex</p>
          </div>
          <button type="button" className="chat-close" onClick={cerrarChat} aria-label="Cerrar chat">
            <span dangerouslySetInnerHTML={{ __html: ICON_CHAT_CLOSE }} />
          </button>
        </div>

        <div className="chat-messages" ref={mensajesRef} onClick={clicEnMensajes}>
          {mensajes.map((m, i) => (
            <div className={`msg ${m.role === 'user' ? 'user' : 'bot'}`} key={i}>
              <div className="msg-avatar" dangerouslySetInnerHTML={{ __html: m.role === 'user' ? ICON_USER : ICON_BOT }} />
              <div>
                {m.role === 'user'
                  ? <div className="msg-bubble">{m.content}</div>
                  : <div className="msg-bubble" dangerouslySetInnerHTML={{ __html: formatearMensaje(m.content) }} />}
                {m.propuestas?.map((p, j) => (
                  <TarjetaPropuesta key={j} propuesta={p} aplicada={agregadas.has(`${i}-${j}`)}
                    enCarrito={estaEnCarrito(p)} onAplicar={() => aplicarPropuesta(`${i}-${j}`, p)} />
                ))}
                <div className="msg-time">{m.time}</div>
              </div>
            </div>
          ))}
          <div className={`typing-indicator ${escribiendo ? 'visible' : ''}`}>
            <div className="msg-avatar" dangerouslySetInnerHTML={{ __html: ICON_BOT }} />
            <div className="typing-bubble">
              <span className="typing-dot"></span><span className="typing-dot"></span><span className="typing-dot"></span>
            </div>
          </div>
        </div>

        {verSugerencias && (
          <div className="quick-suggestions">
            {SUGERENCIAS.map((s) => (
              <button type="button" className="suggestion-chip" key={s} onClick={() => enviar(s)}>{s}</button>
            ))}
          </div>
        )}

        <div className="chat-input-row">
          <input
            type="text"
            className="chat-input"
            ref={inputRef}
            value={entrada}
            onChange={(e) => setEntrada(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') enviar() }}
            placeholder="Escribe tu pregunta..."
          />
          <button type="button" className="chat-send" onClick={() => enviar()} aria-label="Enviar">
            <span dangerouslySetInnerHTML={{ __html: ICON_SEND_PLANE }} />
          </button>
        </div>

        <a className="chat-to-form" href="/asesoria#solicitar" onClick={irAlFormulario}>
          ¿Tu proyecto es más específico? Solicita asesoría personalizada →
        </a>
      </div>
    </>
  )
}
