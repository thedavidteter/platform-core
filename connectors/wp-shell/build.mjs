#!/usr/bin/env node
/**
 * connectors/wp-shell/build.mjs — Single-shell WordPress plugin generator (MIT).
 * Mirrors the `mobile/apps/*.json` model: every plugin is one JSON manifest in apps/*.json.
 * Generates zero-DB-table GPLv2+ plugins with oEmbed discovery, shortcodes, Gutenberg blocks,
 * strict escaping/nonces, and embedded universal-embed.js (`<ss-widget>`).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const APPS_DIR = path.join(ROOT, 'apps')
const DIST_DIR = path.join(ROOT, 'dist')
const EMBED_JS = fs.readFileSync(
  path.resolve(ROOT, '../../src/integrations/universal-embed.js'),
  'utf8',
)
const CHECK_ONLY = process.argv.includes('--check')

function phpSlug(id) {
  return String(id).replace(/[^a-z0-9_]/gi, '_').toLowerCase()
}

function renderPluginPhp(app) {
  const fn = phpSlug(app.id)
  const constPrefix = fn.toUpperCase()
  const appsList = Array.isArray(app.blocks) && app.blocks.length > 0 ? app.blocks : [
    { appId: app.appId, shortcode: app.shortcode, label: app.displayName, defaultPath: app.defaultPath || '/' },
  ]
  const oembedLines = (app.oembedPatterns || [app.defaultOrigin])
    .filter(Boolean)
    .map((origin) => `\twp_oembed_add_provider( '#${origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/.*#i', '${origin}/api/oembed', true );`)
    .join('\n')

  const shortcodesPhp = appsList
    .map(
      (b) => `\tadd_shortcode( '${b.shortcode}', function ( $atts ) use ( $settings ) {
\t\t$a = shortcode_atts( array( 'path' => '${b.defaultPath || '/'}', 'org' => $settings['org_slug'], 'theme' => 'auto', 'height' => '${b.height || 560}' ), $atts, '${b.shortcode}' );
\t\t$origin = ! empty( $settings['worker_url'] ) ? $settings['worker_url'] : '${app.defaultOrigin}';
\t\twp_enqueue_script( '${app.id}-embed' );
\t\treturn sprintf(
\t\t\t'<ss-widget app="%s" origin="%s" org="%s" path="%s" theme="%s" height="%s" title="%s"></ss-widget>',
\t\t\tesc_attr( '${b.appId}' ),
\t\t\tesc_url( $origin ),
\t\t\tesc_attr( sanitize_title( $a['org'] ) ),
\t\t\tesc_attr( $a['path'] ),
\t\t\tesc_attr( in_array( $a['theme'], array( 'auto', 'light', 'dark' ), true ) ? $a['theme'] : 'auto' ),
\t\t\tesc_attr( (string) max( 160, min( 2400, absint( $a['height'] ) ) ) ),
\t\t\tesc_attr( '${b.label}' )
\t\t);
\t} );`,
    )
    .join('\n')

  return `<?php
/**
 * Plugin Name:       ${app.displayName}
 * Plugin URI:        ${app.defaultOrigin}/about
 * Description:       ${app.description}
 * Version:           ${app.version || '0.2.0'}
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            ${app.author || 'Set & Signal Contributors'}
 * License:           GPLv2 or later
 * License URI:       https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
 * Text Domain:       ${app.id}
 */

if ( ! defined( 'ABSPATH' ) ) {
\texit;
}

define( '${constPrefix}_VERSION', '${app.version || '0.2.0'}' );
define( '${constPrefix}_OPTION', '${fn}_settings' );

function ${fn}_get_settings() {
\t$defaults = array(
\t\t'worker_url' => '${app.defaultOrigin}',
\t\t'org_slug'   => '',
\t\t'api_key'    => '',
\t);
\t$saved = get_option( ${constPrefix}_OPTION, array() );
\treturn wp_parse_args( is_array( $saved ) ? $saved : array(), $defaults );
}

function ${fn}_sanitize_settings( $input ) {
\t$data = is_array( $input ) ? $input : array();
\t$url  = isset( $data['worker_url'] ) ? untrailingslashit( esc_url_raw( trim( (string) $data['worker_url'] ), array( 'http', 'https' ) ) ) : '${app.defaultOrigin}';
\treturn array(
\t\t'worker_url' => ! empty( $url ) ? $url : '${app.defaultOrigin}',
\t\t'org_slug'   => isset( $data['org_slug'] ) ? sanitize_title( (string) $data['org_slug'] ) : '',
\t\t'api_key'    => isset( $data['api_key'] ) ? sanitize_text_field( trim( (string) $data['api_key'] ) ) : '',
\t);
}

add_action( 'init', function () {
\twp_register_script(
\t\t'${app.id}-embed',
\t\tplugins_url( 'assets/ss-widget.js', __FILE__ ),
\t\tarray(),
\t\t${constPrefix}_VERSION,
\t\ttrue
\t);
${oembedLines}
\t$settings = ${fn}_get_settings();
${shortcodesPhp}
} );

add_action( 'admin_menu', function () {
\tadd_options_page(
\t\t'${app.displayName}',
\t\t'${app.displayName}',
\t\t'manage_options',
\t\t'${app.id}',
\t\t'${fn}_render_settings_page'
\t);
} );

add_action( 'admin_post_${fn}_save', function () {
\tif ( ! current_user_can( 'manage_options' ) ) {
\t\twp_die( esc_html__( 'Forbidden', '${app.id}' ), 403 );
\t}
\tcheck_admin_referer( '${fn}_save_action', '${fn}_nonce' );
\t$raw = isset( $_POST['${fn}'] ) ? wp_unslash( $_POST['${fn}'] ) : array();
\tupdate_option( ${constPrefix}_OPTION, ${fn}_sanitize_settings( $raw ), false );
\twp_safe_redirect( add_query_arg( array( 'page' => '${app.id}', 'updated' => '1' ), admin_url( 'options-general.php' ) ) );
\texit;
} );

function ${fn}_render_settings_page() {
\tif ( ! current_user_can( 'manage_options' ) ) {
\t\treturn;
\t}
\t$s = ${fn}_get_settings();
\techo '<div class="wrap"><h1>' . esc_html( '${app.displayName}' ) . '</h1>';
\techo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
\techo '<input type="hidden" name="action" value="${fn}_save">';
\twp_nonce_field( '${fn}_save_action', '${fn}_nonce' );
\techo '<table class="form-table"><tr><th>Origin URL</th><td><input class="regular-text" type="url" name="${fn}[worker_url]" value="' . esc_attr( $s['worker_url'] ) . '"></td></tr>';
\techo '<tr><th>Org Slug</th><td><input class="regular-text" type="text" name="${fn}[org_slug]" value="' . esc_attr( $s['org_slug'] ) . '"></td></tr>';
\techo '<tr><th>API Key (optional)</th><td><input class="regular-text" type="password" autocomplete="off" name="${fn}[api_key]" value="' . esc_attr( $s['api_key'] ) . '"></td></tr></table>';
\tsubmit_button();
\techo '</form></div>';
}
`
}

function renderReadme(app) {
  const shortcodes = (Array.isArray(app.blocks) && app.blocks.length > 0 ? app.blocks : [{ shortcode: app.shortcode }])
    .map((b) => `[${b.shortcode}]`)
    .join(', ')
  return `=== ${app.displayName} ===
Contributors: setandsignal
Requires at least: 6.0
Requires PHP: 7.4
Stable tag: ${app.version || '0.2.0'}
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html

${app.description}

== Description ==

Thin WordPress connector generated from the single-shell wp-shell template.
Uses zero custom database tables, supports automatic oEmbed, and embeds live
<ss-widget> views from ${app.defaultOrigin}.

Shortcodes: ${shortcodes}

== External Service Disclosure ==

This plugin connects your WordPress site to ${app.defaultOrigin} (or a self-hosted
instance you configure in Settings) to render live embedded widgets and resolve oEmbed URLs.
`
}

const files = fs.readdirSync(APPS_DIR).filter((f) => f.endsWith('.json')).sort()
let drift = []

for (const file of files) {
  const app = JSON.parse(fs.readFileSync(path.join(APPS_DIR, file), 'utf8'))
  const outDir = path.join(DIST_DIR, app.id)
  const expected = {
    [`${app.id}.php`]: renderPluginPhp(app),
    'readme.txt': renderReadme(app),
    'assets/ss-widget.js': EMBED_JS,
  }
  for (const [rel, content] of Object.entries(expected)) {
    const dest = path.join(outDir, rel)
    if (CHECK_ONLY) {
      const actual = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null
      if (actual !== content) drift.push(`${app.id}/${rel}`)
    } else {
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.writeFileSync(dest, content, 'utf8')
    }
  }
}

if (CHECK_ONLY) {
  if (drift.length) {
    console.error('[wp-shell] DRIFT detected:', drift.join(', '))
    process.exit(1)
  }
  console.log(`[wp-shell] OK (${files.length} plugins in sync)`)
} else {
  console.log(`[wp-shell] Built ${files.length} WordPress plugins → ${DIST_DIR}`)
}
