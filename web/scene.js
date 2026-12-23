"use strict";

(() => {
  const canvas = document.getElementById("model-scene");
  const stage = canvas.parentElement;
  const toggle = document.getElementById("motion-toggle");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let model = "cdc";
  let renderer;
  let playing = !reducedMotion.matches;
  let onScreen = true;
  let frame = 0;
  let lastTime = 0;
  let yaw = -.25;
  let pitch = -.15;
  let pointer;

  function requestDraw() {
    if (renderer && !frame && onScreen && !document.hidden) {
      frame = requestAnimationFrame(draw);
    }
  }

  function draw(time) {
    frame = 0;
    if (!renderer || !onScreen || document.hidden) return;
    if (playing && !pointer && lastTime) {
      yaw += Math.min((time - lastTime) / 1000, .05) * .42;
    }
    lastTime = time;
    renderer.draw(model, yaw, pitch);
    if (playing && !pointer) requestDraw();
  }

  function updateMotion() {
    stage.dataset.motion = playing ? "on" : "off";
    toggle.textContent = playing ? "Jeda putaran" : "Putar 3D";
    lastTime = 0;
    requestDraw();
  }

  function fallback() {
    renderer = undefined;
    canvas.hidden = true;
    stage.classList.remove("has-scene");
  }

  window.annScene = {
    setModel(kind) {
      model = kind;
      yaw = -.25;
      pitch = -.15;
      lastTime = 0;
      requestDraw();
    },
  };

  try {
    renderer = createRenderer(canvas);
  } catch (error) {
    console.warn("Ilustrasi 3D beralih ke tampilan gambar.", error);
  }
  if (renderer) {
    canvas.hidden = false;
    stage.classList.add("has-scene");
    canvas.addEventListener("webglcontextlost", fallback);
    new ResizeObserver(requestDraw).observe(stage);
  }
  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    playing = !playing;
    updateMotion();
  });
  reducedMotion.addEventListener("change", event => {
    playing = !event.matches;
    updateMotion();
  });
  document.addEventListener("visibilitychange", () => {
    lastTime = 0;
    requestDraw();
  });
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    lastTime = 0;
    requestDraw();
  }).observe(stage);
  canvas.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    yaw += (event.clientX - pointer.x) * .012;
    pitch = Math.max(-1.2, Math.min(1.2, pitch + (event.clientY - pointer.y) * .009));
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    requestDraw();
  });
  canvas.addEventListener("lostpointercapture", () => {
    pointer = undefined;
    lastTime = 0;
    requestDraw();
  });
  canvas.addEventListener("keydown", event => {
    switch (event.key) {
      case "ArrowLeft": yaw -= .17; break;
      case "ArrowRight": yaw += .17; break;
      case "ArrowUp": pitch = Math.max(-1.2, pitch - .17); break;
      case "ArrowDown": pitch = Math.min(1.2, pitch + .17); break;
      default: return;
    }
    event.preventDefault();
    requestDraw();
  });
  updateMotion();

  function createRenderer(target) {
    const gl = target.getContext("webgl", { alpha: true, antialias: true, preserveDrawingBuffer: true });
    if (!gl) return null;

    // Lighting uses smooth surface normals and a procedural speckle pattern for the beans.
    const vertexSource = `
      attribute vec3 position;
      attribute vec3 normal;
      uniform vec2 angles;
      uniform vec2 offset;
      uniform vec2 viewport;
      uniform float size;
      uniform float roll;
      varying vec3 surface;
      varying vec3 lightingNormal;

      vec3 rotate(vec3 p) {
        float cy = cos(angles.x), sy = sin(angles.x);
        float cx = cos(angles.y), sx = sin(angles.y);
        float cz = cos(roll), sz = sin(roll);
        p = vec3(cy*p.x + sy*p.z, p.y, -sy*p.x + cy*p.z);
        p = vec3(p.x, cx*p.y - sx*p.z, sx*p.y + cx*p.z);
        return vec3(cz*p.x - sz*p.y, sz*p.x + cz*p.y, p.z);
      }

      void main() {
        surface = position;
        lightingNormal = rotate(normal);
        vec3 point = rotate(position) * size;
        gl_Position = vec4((point.xy + offset) * viewport, -point.z * .47, 1.0);
      }
    `;
    const fragmentSource = `
      precision mediump float;
      uniform vec3 base;
      uniform vec3 fleck;
      uniform float textureStrength;
      uniform float heartMark;
      varying vec3 surface;
      varying vec3 lightingNormal;

      float grain(vec3 p) {
        return fract(sin(dot(p, vec3(73.7, 98.3, 29.1))) * 1517.17);
      }
      float noise(vec3 p) {
        vec3 cell = floor(p);
        vec3 f = fract(p);
        f = f*f*(3.0 - 2.0*f);
        float a = mix(grain(cell), grain(cell+vec3(1,0,0)), f.x);
        float b = mix(grain(cell+vec3(0,1,0)), grain(cell+vec3(1,1,0)), f.x);
        float c = mix(grain(cell+vec3(0,0,1)), grain(cell+vec3(1,0,1)), f.x);
        float d = mix(grain(cell+vec3(0,1,1)), grain(cell+vec3(1,1,1)), f.x);
        return mix(mix(a,b,f.y),mix(c,d,f.y),f.z);
      }
      float distanceToLine(vec2 p, vec2 a, vec2 b) {
        vec2 v = b - a;
        return length(p - a - v * clamp(dot(p - a,v) / dot(v,v),0.0,1.0));
      }

      void main() {
        vec3 n = normalize(lightingNormal);
        vec3 light = normalize(vec3(-.42,.65,.8));
        float diffuse = max(dot(n,light),0.0);
        float bounce = max(dot(n,normalize(vec3(.9,-.35,.15))),0.0);
        float specular = pow(max(dot(n,normalize(light+vec3(0,0,1))),0.0),26.0);
        float spots = noise(surface * vec3(9,13,12)) + .35*noise(surface*24.0);
        vec3 glaze = mix(base,fleck,smoothstep(.66,.75,spots)*textureStrength);
        glaze *= .94 + .10*noise(surface*78.0);
        if (heartMark > .5 && surface.z > 0.0) {
          vec2 p = surface.xy;
          float trace = distanceToLine(p,vec2(-.69,-.05),vec2(-.32,-.05));
          trace = min(trace,distanceToLine(p,vec2(-.32,-.05),vec2(-.16,.13)));
          trace = min(trace,distanceToLine(p,vec2(-.16,.13),vec2(-.05,-.16)));
          trace = min(trace,distanceToLine(p,vec2(-.05,-.16),vec2(.12,.28)));
          trace = min(trace,distanceToLine(p,vec2(.12,.28),vec2(.26,-.05)));
          trace = min(trace,distanceToLine(p,vec2(.26,-.05),vec2(.69,-.05)));
          glaze = mix(glaze,vec3(1.0,.71,.57),1.0-smoothstep(.024,.038,trace));
        }
        gl_FragColor = vec4(glaze*(.43+.63*diffuse+.14*bounce) + .16*specular, 1.0);
      }
    `;

    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);

    const attributes = ["position", "normal"].map(name => gl.getAttribLocation(program, name));
    const uniform = Object.fromEntries(
      ["angles", "offset", "viewport", "size", "roll", "base", "fleck", "textureStrength", "heartMark"]
        .map(name => [name, gl.getUniformLocation(program, name)]),
    );

    function bean(u, v) {
      const x = Math.cos(u);
      const curve = .25 * x * x - .10 * Math.exp(-7 * x * x);
      return [x, .54 * Math.sin(u) * Math.cos(v) + curve, .43 * Math.sin(u) * Math.sin(v)];
    }

    function heart(u, v) {
      const radius = Math.pow(Math.sin(u), .8);
      const vertical = (13 * Math.cos(v) - 5 * Math.cos(2*v) - 2 * Math.cos(3*v) - Math.cos(4*v) + 2) / 17;
      return [radius * Math.sin(v)**3, radius * vertical, .47 * Math.cos(u)];
    }

    function mesh(sample, invert = false) {
      const points = [];
      const rows = 38;
      const columns = 56;
      const delta = .002;
      function point(row, column) {
        const u = Math.max(delta, Math.min(Math.PI - delta, Math.PI * row / rows));
        const v = 2 * Math.PI * column / columns;
        const p = sample(u, v);
        const aheadU = sample(u + delta, v);
        const behindU = sample(u - delta, v);
        const aheadV = sample(u, v + delta);
        const behindV = sample(u, v - delta);
        const [ax, ay, az] = aheadU.map((value, i) => value - behindU[i]);
        const [bx, by, bz] = aheadV.map((value, i) => value - behindV[i]);
        const n = [ay*bz-az*by, az*bx-ax*bz, ax*by-ay*bx];
        const length = Math.hypot(...n) || 1;
        return [...p, ...n.map(value => value / length * (invert ? -1 : 1))];
      }
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          const a = point(row, column);
          const b = point(row + 1, column);
          const c = point(row, column + 1);
          const d = point(row + 1, column + 1);
          points.push(...a, ...b, ...c, ...b, ...d, ...c);
        }
      }
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
      return { buffer, count: points.length / 6 };
    }
    const beanMesh = mesh(bean);
    const heartMesh = mesh(heart, true);

    function renderMesh(object, size, x, y, yawAngle, pitchAngle, spin, base, fleck, strength) {
      gl.bindBuffer(gl.ARRAY_BUFFER, object.buffer);
      attributes.forEach((attribute, i) => {
        gl.enableVertexAttribArray(attribute);
        gl.vertexAttribPointer(attribute, 3, gl.FLOAT, false, 24, 12*i);
      });
      gl.uniform2f(uniform.offset, x, y);
      gl.uniform2f(uniform.angles, yawAngle, pitchAngle);
      gl.uniform1f(uniform.size, size);
      gl.uniform1f(uniform.roll, spin);
      gl.uniform3fv(uniform.base, base);
      gl.uniform3fv(uniform.fleck, fleck);
      gl.uniform1f(uniform.textureStrength, strength);
      gl.uniform1f(uniform.heartMark, object === heartMesh ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, object.count);
    }

    return {
      draw(kind, yawAngle, pitchAngle) {
        const density = Math.min(devicePixelRatio, 1.75);
        const width = Math.round(target.clientWidth * density);
        const height = Math.round(target.clientHeight * density);
        if (!width || !height) return;
        if (target.width !== width || target.height !== height) {
          target.width = width;
          target.height = height;
          gl.viewport(0, 0, width, height);
        }
        const aspect = width / height;
        const scale = Math.min(1, aspect / 1.65);
        gl.uniform2f(uniform.viewport, scale / aspect, scale);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        if (kind === "cdc") {
          renderMesh(heartMesh, .78, .08, .02, yawAngle, pitchAngle, -.14, [.91,.36,.28], [1,.54,.42], .12);
        } else {
          renderMesh(beanMesh, .77, .03, .04, yawAngle, pitchAngle, -.42, [.91,.66,.43], [.40,.13,.11], .86);
          renderMesh(beanMesh, .42, -.97, -.36, yawAngle + .9, pitchAngle, .53, [.65,.30,.18], [.28,.09,.08], .5);
          renderMesh(beanMesh, .43, .96, .27, yawAngle - 1.2, pitchAngle, -.28, [.95,.79,.57], [.86,.61,.37], .21);
        }
      },
    };
  }
})();
