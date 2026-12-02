const vertexSource = `
attribute vec2 a_corner;
uniform vec2 u_origin;
uniform vec2 u_extent;
uniform vec2 u_viewport;
varying vec2 v_pixel;

void main() {
  v_pixel = u_origin + a_corner * u_extent;
  vec2 clip = v_pixel / u_viewport * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`;

const fragmentSource = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform sampler2D u_scene;
uniform vec2 u_viewport;
uniform vec4 u_bounds;
uniform vec2 u_light;
uniform float u_radius;
uniform float u_coverage;
uniform float u_glass;
uniform float u_dark;
uniform bool u_darkMode;
uniform float u_deep;
uniform float u_press;
uniform bool u_lens;
uniform vec3 u_tint;
varying vec2 v_pixel;

vec3 sceneAt(vec2 pixel) {
  return texture2D(u_scene, pixel / u_viewport).rgb;
}

float luminance(vec3 color) {
  return dot(color, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  if (!u_lens) {
    gl_FragColor = vec4(sceneAt(v_pixel), 1.0);
    return;
  }

  vec2 center = u_bounds.xy + u_bounds.zw * 0.5;
  vec2 local = v_pixel - center;
  vec2 face = abs(local) - u_bounds.zw * 0.5 + u_radius;
  vec2 corner = max(face, 0.0);
  float cornerLength = length(corner);
  float distance = cornerLength + min(max(face.x, face.y), 0.0) - u_radius;
  float coverage = 1.0 - smoothstep(-u_coverage, u_coverage, distance);
  if (coverage <= 0.0) discard;

  vec2 axis = face.x > face.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec2 outward = (cornerLength > 0.001 ? corner / cornerLength : axis) * sign(local);
  float inset = max(-distance, 0.0);
  float lip = min(u_bounds.w * 0.32, mix(17.0, 24.0, u_deep));
  float shoulder = 1.0 - smoothstep(0.0, lip, inset);
  float slope = 0.96 * shoulder;
  vec3 normal = vec3(outward * slope, sqrt(max(1.0 - slope * slope, 0.0)));
  vec3 ray = refract(vec3(0.0, 0.0, -1.0), normal, 1.0 / 1.46);
  float thickness = mix(41.0, 55.0, u_deep) * (1.0 + u_press * 0.17);
  vec2 displaced = v_pixel + thickness * ray.xy / max(-ray.z, 0.15);

  // Separate wavelengths subtly at the curved shoulder, keeping the centre neutral.
  vec2 fringe = (displaced - v_pixel) * shoulder * 0.035;
  vec3 transmission = vec3(sceneAt(displaced + fringe).r, sceneAt(displaced).g, sceneAt(displaced - fringe).b);
  float roughness = mix(0.9, 3.8, u_glass) * (1.0 - shoulder * 0.7);
  vec3 softTransmission = (
    sceneAt(displaced + vec2(roughness, 0.0)) +
    sceneAt(displaced - vec2(roughness, 0.0)) +
    sceneAt(displaced + vec2(0.0, roughness)) +
    sceneAt(displaced - vec2(0.0, roughness))
  ) * 0.25;
  transmission = mix(transmission, softTransmission, mix(0.24, 0.55, u_glass));

  // The face compresses extreme values so dark and light type stay readable.
  // Saturated scene colors and sharp detail remain visible along the lip.
  float sourceTone = luminance(transmission);
  float lightFace = mix(mix(0.66, 0.985, sourceTone), 0.945, u_glass * 0.23);
  float darkFace = mix(0.085, mix(0.12, 0.36, sourceTone), 1.0 - u_glass * 0.22);
  float faceTone = mix(lightFace, darkFace, u_dark);
  vec3 faceColor = vec3(faceTone) + (transmission - sourceTone) * mix(0.57, 0.48, u_dark);
  faceColor += u_tint * mix(.16, .22, u_dark);
  vec3 material = mix(faceColor, transmission, pow(shoulder, 2.2) * mix(0.85, 0.66, u_glass));

  vec3 reflected = sceneAt(v_pixel + outward * (8.0 + lip * shoulder));
  vec2 lightDirection = normalize(vec2(-0.52, -0.85) + u_light * vec2(0.45, 0.50));
  float direction = dot(outward, lightDirection);
  float fresnel = 0.035 + 0.965 * pow(1.0 - normal.z, 5.0);
  float shine = pow(max(direction, 0.0), 2.8) * shoulder * shoulder;
  float strength = (0.24 + luminance(reflected) * 0.45) * (1.0 + 0.28 * u_press);
  vec3 reflection = clamp(reflected + vec3(0.24), 0.0, 1.0);
  if (u_darkMode) {
    // Borrow the local glass color so bright scenery cannot turn the rim white.
    material *= 1.0 - 0.14 * shoulder * shoulder;
    reflection = mix(material, reflected, 0.18) + vec3(0.012);
    strength *= 0.45;
  }
  material = mix(material, reflection, fresnel * shoulder + shine * strength * 0.77);
  material *= 1.0 - pow(max(-direction, 0.0), 2.6) * shoulder * shoulder * 0.09;
  gl_FragColor = vec4(clamp(material, 0.0, 1.0), coverage);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

function buildProgram(gl) {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = vertex && fragment ? gl.createProgram() : null;
  if (program) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  if (vertex) gl.deleteShader(vertex);
  if (fragment) gl.deleteShader(fragment);
  if (!program || gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
  return null;
}

const uniforms = [
  'origin', 'extent', 'viewport', 'scene', 'bounds', 'light', 'radius',
  'coverage', 'glass', 'dark', 'darkMode', 'deep', 'press', 'lens', 'tint',
];

/** CSS-pixel geometry; top-left origin. Pass a new scene object when its pixels change. */
export function createOpticalRenderer(canvas) {
  let gl;
  try {
    gl = canvas.getContext('webgl', {
      alpha: false, antialias: false, depth: false, stencil: false,
    });
  } catch { return null; }
  if (!gl) return null;

  const program = buildProgram(gl);
  if (!program) return null;
  const rectangle = gl.createBuffer();
  const source = gl.createTexture();
  if (!rectangle || !source) {
    if (rectangle) gl.deleteBuffer(rectangle);
    if (source) gl.deleteTexture(source);
    gl.deleteProgram(program);
    return null;
  }

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, rectangle);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'a_corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  const uniform = Object.fromEntries(uniforms.map(name => [name, gl.getUniformLocation(program, 'u_' + name)]));
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, source);
  gl.uniform1i(uniform.scene, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  const viewportLimit = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const textureLimit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  let uploadedScene;
  let alive = true;

  function drawRectangle(x, y, width, height) {
    gl.uniform2f(uniform.origin, x, y);
    gl.uniform2f(uniform.extent, width, height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  return {
    draw({ width, height, scale, scene, panels, dark, darkMode, glass }) {
      if (!alive || gl.isContextLost() || !(width > 0 && height > 0 && scale > 0) ||
          !(scene?.width > 0 && scene?.height > 0) || scene.width > textureLimit || scene.height > textureLimit) {
        return false;
      }

      const dpr = Math.min(scale, viewportLimit[0] / width, viewportLimit[1] / height);
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      gl.viewport(0, 0, pixelWidth, pixelHeight);

      if (uploadedScene !== scene) {
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scene);
        } catch { return false; }
        if (gl.getError() !== gl.NO_ERROR) return false;
        uploadedScene = scene;
      }
      gl.uniform2f(uniform.viewport, width, height);
      gl.uniform1i(uniform.lens, 0);
      drawRectangle(0, 0, width, height);

      gl.uniform1i(uniform.lens, 1);
      gl.uniform1f(uniform.coverage, 0.8 / dpr);
      gl.uniform1f(uniform.glass, Math.min(1, Math.max(0, glass ?? 0.55)));
      gl.uniform1f(uniform.dark, Number(Boolean(dark)));
      gl.uniform1i(uniform.darkMode, Number(Boolean(darkMode)));
      const bleed = Math.max(1, 1 / dpr);
      for (const panel of panels) {
        const { x, y, width: w, height: h, radius, kind, press = 0, lightX = 0, lightY = 0, tint } = panel;
        if (w <= 0 || h <= 0 || x + w < 0 || x > width || y + h < 0 || y > height) continue;
        if (tint) {
          const tone = tint[0] * .2126 + tint[1] * .7152 + tint[2] * .0722;
          gl.uniform3f(uniform.tint, tint[0] - tone, tint[1] - tone, tint[2] - tone);
        } else gl.uniform3f(uniform.tint, 0, 0, 0);
        gl.uniform4f(uniform.bounds, x, y, w, h);
        gl.uniform1f(uniform.radius, Math.max(0, Math.min(w / 2, h / 2, radius)));
        gl.uniform1f(uniform.deep, Number(kind === 'identity'));
        gl.uniform1f(uniform.press, Math.min(1, Math.max(0, press)));
        gl.uniform2f(uniform.light, lightX, lightY);
        drawRectangle(x - bleed, y - bleed, w + 2 * bleed, h + 2 * bleed);
      }
      return !gl.isContextLost();
    },
    destroy() {
      alive = false;
      uploadedScene = undefined;
      gl.deleteTexture(source);
      gl.deleteBuffer(rectangle);
      gl.deleteProgram(program);
    },
  };
}
