/** Recombine the original VP9 packets on the GPU so native alpha does not force
 * software decoding. Both streams retain the same timestamps and audio clock.
 * The mask stays muted; only the color stream is ever audible. */
export function createFloralVideoRenderer(
	video,
	canvas,
	mask,
	{ signal, original },
) {
	const layer = video.parentElement;
	const gl = canvas.getContext("webgl", {
		alpha: true,
		premultipliedAlpha: true,
		antialias: false,
		depth: false,
		stencil: false,
	});
	if (!gl) throw new Error("Floral compositing unavailable");
	const listeners = new AbortController();
	const events = { signal: listeners.signal };
	const shaders = [];
	const textures = [];
	let program, buffer, crop, videoFrame, observer;
	let disposed = false;
	let split = true;
	let running = false;
	let starting = false;
	let synchronizing = false;
	let suspended = false;
	let recovery;
	let lastSync = 0;
	let graphicsReleased = false;
	let generation = 0;
	let warmed = false;
	// The source mask is fully opaque through frame 453. Use native video
	// presentation until just before that boundary, then composite only the tail.
	const compositeFrom = 7.5;
	function stopFrames() {
		if (videoFrame !== undefined) video.cancelVideoFrameCallback(videoFrame);
		videoFrame = undefined;
	}
	function releaseGraphics() {
		if (graphicsReleased) return;
		graphicsReleased = true;
		stopFrames();
		observer?.disconnect();
		for (const texture of textures) gl.deleteTexture(texture);
		if (buffer) gl.deleteBuffer(buffer);
		if (program) gl.deleteProgram(program);
		for (const shader of shaders) gl.deleteShader(shader);
		canvas.width = canvas.height = 1;
		canvas.hidden = true;
		delete layer.dataset.floralSplit;
		delete layer.dataset.floralCompositing;
	}
	function dispose() {
		if (disposed) return;
		disposed = true;
		generation++;
		running = false;
		video.pause();
		listeners.abort();
		releaseGraphics();
		mask.pause();
		mask.removeAttribute("src");
		mask.load();
	}
	function ready() {
		const media = split ? [video, mask] : [video];
		return media.every(
			(item) => item.readyState >= 2 && !item.seeking && !item.error,
		);
	}
	function waitReady() {
		return new Promise((resolve, reject) => {
			const pending = new AbortController();
			let timer;
			let settled = false;
			const finish = (error) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				pending.abort();
				error ? reject(error) : resolve();
			};
			const check = () => {
				if (disposed || signal.aborted)
					finish(new DOMException("Aborted", "AbortError"));
				else if (video.error || (split && mask.error))
					finish(new Error("Floral media unavailable"));
				else if (ready()) finish();
			};
			for (const item of [video, mask])
				for (const event of ["loadeddata", "canplay", "seeked", "error"])
					item.addEventListener(event, check, { signal: pending.signal });
			signal.addEventListener("abort", check, {
				once: true,
				signal: pending.signal,
			});
			timer = setTimeout(
				() => finish(new Error("Floral media timed out")),
				15000,
			);
			check();
		});
	}
	function nativeFallback() {
		if (!split || disposed) return recovery;
		const time = video.currentTime;
		split = false;
		generation++;
		starting = false;
		video.pause();
		mask.pause();
		mask.removeAttribute("src");
		mask.load();
		stopFrames();
		observer?.disconnect();
		video.src = original;
		if (time > 0) video.currentTime = time;
		recovery = waitReady().then(() => {
			if (disposed) return;
			// Keep the last composited frame until its replacement is ready.
			releaseGraphics();
			if (running && !disposed) {
				suspended = document.hidden;
				if (!suspended) return video.play();
			}
		});
		// The caller and native error handler retain the normal retry/skip flow.
		recovery.catch(() => {});
		return recovery;
	}
	function compile(type, source) {
		const shader = gl.createShader(type);
		if (!shader) throw new Error("Floral shader unavailable");
		shaders.push(shader);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
			throw new Error("Floral shader failed");
		return shader;
	}
	try {
		program = gl.createProgram();
		if (!program) throw new Error("Floral program unavailable");
		gl.attachShader(
			program,
			compile(
				gl.VERTEX_SHADER,
				`
			attribute vec2 position; varying vec2 uv;
			void main() { uv = (position + 1.0) * 0.5; gl_Position = vec4(position, 0.0, 1.0); }
		`,
			),
		);
		gl.attachShader(
			program,
			compile(
				gl.FRAGMENT_SHADER,
				`
			precision mediump float;
			uniform sampler2D colorFrame; uniform sampler2D alphaFrame;
			uniform vec2 crop; varying vec2 uv;
			void main() {
				vec2 p = (uv - 0.5) * crop + 0.5;
				vec3 rgb = texture2D(colorFrame, p).rgb;
				float alpha = texture2D(alphaFrame, p).r;
				gl_FragColor = vec4(rgb * alpha, alpha);
			}
		`,
			),
		);
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS))
			throw new Error("Floral program failed");
		gl.useProgram(program);
		buffer = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		gl.bufferData(
			gl.ARRAY_BUFFER,
			new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
			gl.STATIC_DRAW,
		);
		const position = gl.getAttribLocation(program, "position");
		gl.enableVertexAttribArray(position);
		gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
		for (const [unit, name] of [
			[0, "colorFrame"],
			[1, "alphaFrame"],
		]) {
			const texture = gl.createTexture();
			if (!texture) throw new Error("Floral texture unavailable");
			textures.push(texture);
			gl.activeTexture(gl.TEXTURE0 + unit);
			gl.bindTexture(gl.TEXTURE_2D, texture);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
			gl.uniform1i(gl.getUniformLocation(program, name), unit);
		}
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
		crop = gl.getUniformLocation(program, "crop");
	} catch (error) {
		dispose();
		throw error;
	}
	function resize() {
		if (disposed || !split) return;
		const { width, height } = layer.getBoundingClientRect();
		if (!width || !height) return;
		const sourceWidth = video.videoWidth || 3840;
		const sourceHeight = video.videoHeight || 2160;
		const cover = Math.max(width / sourceWidth, height / sourceHeight);
		// Match object-fit: cover. Never allocate more pixels than the 4K source.
		const density = Math.min(devicePixelRatio || 1, 1 / cover);
		const targetWidth = Math.max(1, Math.round(width * density));
		const targetHeight = Math.max(1, Math.round(height * density));
		if (canvas.width !== targetWidth) canvas.width = targetWidth;
		if (canvas.height !== targetHeight) canvas.height = targetHeight;
		gl.viewport(0, 0, canvas.width, canvas.height);
		gl.uniform2f(
			crop,
			width / (sourceWidth * cover),
			height / (sourceHeight * cover),
		);
	}
	function draw() {
		if (disposed || !split || !ready()) return;
		const compositing = video.currentTime >= compositeFrom;
		if (!compositing) {
			delete layer.dataset.floralCompositing;
			// Allocate textures and warm the shader behind the opener, rather than
			// paying for their first upload at the visible transparency boundary.
			if (warmed) return;
		}
		try {
			for (const [unit, item] of [
				[0, video],
				[1, mask],
			]) {
				gl.activeTexture(gl.TEXTURE0 + unit);
				gl.bindTexture(gl.TEXTURE_2D, textures[unit]);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, item);
			}
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
			warmed = true;
			if (compositing && !layer.hasAttribute("data-floral-compositing"))
				layer.dataset.floralCompositing = "";
		} catch {
			nativeFallback();
		}
	}
	async function resumePair() {
		if (disposed || !running || starting || document.hidden || !ready()) return;
		starting = true;
		suspended = false;
		const current = generation;
		try {
			await playPair();
		} catch {
			if (!disposed && running && current === generation) nativeFallback();
		} finally {
			if (current === generation) starting = false;
		}
	}
	function frame() {
		videoFrame = undefined;
		if (disposed || !split) return;
		const drift = mask.currentTime - video.currentTime;
		// A stalled decoder must not leave petals on a different frame from RGB.
		if (
			running &&
			Math.abs(drift) > 0.08 &&
			performance.now() - lastSync > 500
		) {
			lastSync = performance.now();
			synchronizing = true;
			suspended = true;
			video.pause();
			mask.pause();
			mask.currentTime = video.currentTime;
		} else draw();
		if (!disposed && split) videoFrame = video.requestVideoFrameCallback(frame);
	}
	function pausePair() {
		if (!running || starting || disposed || video.ended) return;
		suspended = true;
		video.pause();
		mask.pause();
	}
	for (const item of [video, mask]) {
		item.addEventListener("waiting", pausePair, events);
		item.addEventListener(
			"canplay",
			() => {
				if (suspended) resumePair();
			},
			events,
		);
		item.addEventListener(
			"seeked",
			() => {
				if (synchronizing && ready()) {
					synchronizing = false;
					resumePair();
				}
				draw();
			},
			events,
		);
		item.addEventListener("loadeddata", draw, events);
		item.addEventListener(
			"error",
			(event) => {
				if (!split || disposed) return;
				event.stopImmediatePropagation();
				nativeFallback();
			},
			events,
		);
	}
	video.addEventListener(
		"ended",
		() => {
			running = false;
			mask.pause();
			stopFrames();
		},
		events,
	);
	canvas.addEventListener(
		"webglcontextlost",
		(event) => {
			event.preventDefault();
			nativeFallback();
		},
		events,
	);
	document.addEventListener(
		"visibilitychange",
		() => {
			if (document.hidden) pausePair();
			else if (suspended) resumePair();
		},
		events,
	);
	observer = new ResizeObserver(() => {
		resize();
		draw();
	});
	observer.observe(layer);
	mask.muted = true;
	mask.volume = 0;
	canvas.hidden = false;
	layer.dataset.floralSplit = "";
	resize();
	videoFrame = video.requestVideoFrameCallback(frame);
	signal.addEventListener("abort", dispose, { once: true });
	async function playPair() {
		// Wait for both promises even when one rejects. An early rejection must
		// not leave the other decoder starting after a reset or a skip.
		const media = split ? [video, mask] : [video];
		const results = await Promise.allSettled(media.map((item) => item.play()));
		if (running && document.hidden) suspended = true;
		if (disposed || !running || suspended)
			for (const item of media) item.pause();
		const failed = results.find((result) => result.status === "rejected");
		if (failed) throw failed.reason;
	}
	return {
		ready,
		dispose,
		async prime(time) {
			const current = ++generation;
			running = false;
			starting = true;
			try {
				await playPair();
			} finally {
				if (!disposed && current === generation) {
					starting = false;
					video.pause();
					mask.pause();
					video.currentTime = time;
					if (split) mask.currentTime = time;
				}
			}
		},
		reset(time) {
			generation++;
			running = false;
			starting = false;
			suspended = false;
			synchronizing = false;
			video.pause();
			mask.pause();
			video.currentTime = time;
			if (split) mask.currentTime = time;
		},
		async play() {
			const current = ++generation;
			running = true;
			starting = true;
			try {
				await recovery;
				if (disposed || current !== generation || !running) return;
				await waitReady();
				if (disposed || current !== generation || !running) return;
				await playPair();
			} catch (error) {
				if (disposed || !running) return;
				if (current !== generation) {
					await recovery;
					return;
				}
				if (split) await nativeFallback();
				else throw error;
			} finally {
				if (current === generation) starting = false;
			}
		},
	};
}
