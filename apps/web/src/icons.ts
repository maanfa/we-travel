const modules = import.meta.glob('./assets/icons/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>

const icons: Record<string, string> = {}
for (const [path, svg] of Object.entries(modules)) {
  const name = path
    .split('/')
    .pop()!
    .replace(/\.svg$/, '')
  icons[name] = svg
}

export default icons
