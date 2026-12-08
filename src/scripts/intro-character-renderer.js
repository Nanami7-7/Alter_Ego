/** Composite side-by-side RGB/alpha video without a CPU pixel loop. */
export function createIntroCharacterRenderer(
	video,
	canvas,
	{ onFrame, onError },
) {
	const gl = canvas.getContext("webgl", {
		alpha: true,
		premultipliedAlpha: true,
		antialias: false,
		depth: false,
		stencil: false,
	});
	if (!gl) throw new Error("Character compositing unavailable");
	const listeners = new AbortController();
	const shaders = [];
	let program;
	let buffer;
	let texture;
	let videoFrame;
	let animationFrame;
	let disposed = false;
	let presented = false;
	function stopFrames() {
		if (videoFrame !== undefined) video.cancelVideoFrameCallback(videoFrame);
		if (animationFrame !== undefined) cancelAnimationFrame(animationFrame);
		videoFrame = undefined;
		animationFrame = undefined;
	}
	function dispose() {
		if (disposed) return;
		disposed = true;
		stopFrames();
		listeners.abort();
		if (texture) gl.deleteTexture(texture);
		if (buffer) gl.deleteBuffer(buffer);
		if (program) gl.deleteProgram(program);
		for (const shader of shaders) gl.deleteShader(shader);
		canvas.width = canvas.height = 1;
	}
	function fail() {
		if (disposed) return;
		dispose();
		onError();
	}
	function compile(type, source) {
		const shader = gl.createShader(type);
		if (!shader) throw new Error("Character shader unavailable");
		shaders.push(shader);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
			throw new Error("Character shader failed");
		return shader;
	}
	let texel;
	try {
		program = gl.createProgram();
		if (!program) throw new Error("Character program unavailable");
		gl.attachShader(
			program,
			compile(
				gl.VERTEX_SHADER,
				`
			attribute vec2 position;
			varying vec2 uv;
			void main() {
				uv = (position + 1.0) * 0.5;
				gl_Position = vec4(position, 0.0, 1.0);
			}
		`,
			),
		);
		gl.attachShader(
			program,
			compile(
				gl.FRAGMENT_SHADER,
				`
			precision mediump float;
			uniform sampler2D frame;
			uniform vec2 texel;
			varying vec2 uv;
			void main() {
				// Bilinear filtering must not cross the packed RGB/alpha seam.
				float x = mix(texel.x * 0.5, 0.5 - texel.x * 0.5, uv.x);
				float y = mix(texel.y * 0.5, 1.0 - texel.y * 0.5, uv.y);
				vec3 rgb = texture2D(frame, vec2(x, y)).rgb;
				float mask = texture2D(frame, vec2(x + 0.5, y)).r;
				float alpha = clamp((mask - 0.015) / 0.97, 0.0, 1.0);
				gl_FragColor = vec4(rgb * alpha, alpha);
			}
		`,
			),
		);
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS))
			throw new Error("Character program failed");
		gl.useProgram(program);
		buffer = gl.createBuffer();
		texture = gl.createTexture();
		if (!buffer || !texture) throw new Error("Character buffer unavailable");
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		gl.bufferData(
			gl.ARRAY_BUFFER,
			new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
			gl.STATIC_DRAW,
		);
		const position = gl.getAttribLocation(program, "position");
		gl.enableVertexAttribArray(position);
		gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.uniform1i(gl.getUniformLocation(program, "frame"), 0);
		texel = gl.getUniformLocation(program, "texel");
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
	} catch (error) {
		dispose();
		throw error;
	}
	function draw() {
		if (disposed || video.readyState < 2 || !video.videoWidth) return;
		try {
			const width = video.videoWidth / 2;
			const height = video.videoHeight;
			if (canvas.width !== width || canvas.height !== height) {
				canvas.width = width;
				canvas.height = height;
				gl.viewport(0, 0, width, height);
			}
			gl.texImage2D(
				gl.TEXTURE_2D,
				0,
				gl.RGBA,
				gl.RGBA,
				gl.UNSIGNED_BYTE,
				video,
			);
			gl.uniform2f(texel, 1 / video.videoWidth, 1 / video.videoHeight);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
			if (!presented) {
				presented = true;
				onFrame();
			}
		} catch {
			fail();
		}
	}
	function schedule() {
		if (disposed || video.paused || video.ended) return;
		if (video.requestVideoFrameCallback) {
			if (videoFrame !== undefined) return;
			videoFrame = video.requestVideoFrameCallback(() => {
				videoFrame = undefined;
				draw();
				schedule();
			});
		} else if (animationFrame === undefined) {
			animationFrame = requestAnimationFrame(() => {
				animationFrame = undefined;
				draw();
				schedule();
			});
		}
	}
	const events = { signal: listeners.signal };
	video.addEventListener(
		"playing",
		() => {
			draw();
			schedule();
		},
		events,
	);
	for (const name of ["loadeddata", "seeked", "pause", "ended"])
		video.addEventListener(name, draw, events);
	canvas.addEventListener("webglcontextlost", fail, events);
	draw();
	return { draw, dispose };
}
