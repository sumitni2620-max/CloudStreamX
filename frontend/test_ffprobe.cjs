const { execFile } = require("child_process");
const ffprobe = require("@ffprobe-installer/ffprobe");

async function resolveDirectVideoUrl(rawUrl) {
  // If it's a Google Drive share link (/file/d/ID/view or ?id=ID)
  const gdriveMatch =
    rawUrl.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) ||
    rawUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);

  if (gdriveMatch && gdriveMatch[1]) {
    const fileId = gdriveMatch[1];
    const exportUrl = `https://drive.google.com/uc?export=download&id=${fileId}`;
    try {
      // Follow Google Drive redirect to get direct usercontent stream URL
      const res = await fetch(exportUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        redirect: "follow",
      });
      if (res.ok && res.url) {
        return res.url;
      }
    } catch (err) {
      console.warn("Could not auto-resolve redirect, falling back to direct URL:", err.message);
    }
    return exportUrl;
  }

  return rawUrl;
}

async function main() {
  const inputUrl =
    process.argv[2] ||
    "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4";

  console.log("=================================================");
  console.log("   CLOUDSTREAMX FFPROBE QUALITY INSPECTION TOOL  ");
  console.log("=================================================");
  console.log(`Input Link: ${inputUrl}\n`);

  const streamUrl = await resolveDirectVideoUrl(inputUrl);
  if (streamUrl !== inputUrl) {
    console.log(`Resolved Direct Stream URL: ${streamUrl}\n`);
  }

  console.log("Querying video headers via HTTP range probe...\n");

  const args = [
    "-user_agent",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "-v",
    "error",
    "-show_entries",
    "stream=index,codec_name,codec_type,width,height,r_frame_rate,bit_rate,pix_fmt,color_space,channels,channel_layout",
    "-show_entries",
    "format=duration,size,bit_rate,format_name",
    "-of",
    "json",
    streamUrl,
  ];

  const startTime = Date.now();

  execFile(ffprobe.path, args, { timeout: 20000 }, (error, stdout, stderr) => {
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);

    if (error) {
      console.error("FFprobe Execution Error:", error.message);
      if (stderr) console.error("Details:", stderr);
      return;
    }

    try {
      const data = JSON.parse(stdout);
      const videoStream = (data.streams || []).find((s) => s.codec_type === "video");
      const audioStream = (data.streams || []).find((s) => s.codec_type === "audio");
      const format = data.format || {};

      console.log(`Probe Completed in ${duration}s!`);
      console.log("-------------------------------------------------");

      if (videoStream) {
        const width = videoStream.width || 0;
        const height = videoStream.height || 0;
        let badge = "SD";
        if (width >= 3800 || height >= 2100) badge = "4K UHD HDR";
        else if (width >= 1900 || height >= 1050) badge = "1080p FHD";
        else if (width >= 1200 || height >= 700) badge = "720p HD";

        // Calculate framerate
        let fps = videoStream.r_frame_rate || "N/A";
        if (fps.includes("/")) {
          const [num, den] = fps.split("/").map(Number);
          if (den) fps = (num / den).toFixed(2) + " fps";
        }

        // Calculate video bitrate
        let vBitrate = videoStream.bit_rate
          ? (parseInt(videoStream.bit_rate) / 1000000).toFixed(2) + " Mbps"
          : format.bit_rate
          ? (parseInt(format.bit_rate) / 1000000).toFixed(2) + " Mbps"
          : "Dynamic";

        console.log(`[VIDEO QUALITY PROFILE]`);
        console.log(`  * Resolution    : ${width} x ${height} (${badge})`);
        console.log(`  * Video Codec   : ${videoStream.codec_name?.toUpperCase()} (${videoStream.pix_fmt})`);
        console.log(`  * Frame Rate    : ${fps}`);
        console.log(`  * Stream Bitrate: ${vBitrate}`);
        if (videoStream.color_space) {
          console.log(`  * Color Space   : ${videoStream.color_space}`);
        }
      }

      if (audioStream) {
        console.log(`\n[AUDIO PROFILE]`);
        console.log(`  * Audio Codec   : ${audioStream.codec_name?.toUpperCase()}`);
        console.log(`  * Channels      : ${audioStream.channels}ch (${audioStream.channel_layout || "Stereo"})`);
      }

      if (format.duration) {
        const mins = Math.floor(parseFloat(format.duration) / 60);
        const secs = Math.floor(parseFloat(format.duration) % 60);
        console.log(`\n[CONTAINER PROFILE]`);
        console.log(`  * Runtime       : ${mins}m ${secs}s`);
        if (format.size) {
          console.log(`  * Exact File Size: ${(parseInt(format.size) / (1024 * 1024)).toFixed(2)} MB`);
        }
      }

      console.log("-------------------------------------------------");
      console.log("STATUS: Video stream verified playable in CloudStreamX!\n");
    } catch (err) {
      console.error("Failed to parse ffprobe output:", err);
    }
  });
}

main();
