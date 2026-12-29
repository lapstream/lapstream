"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { checkCaptureArgs } = require("../services/captureArgs");
const { splitArgs } = require("../shared/splitArgs.mjs");

test("arguments that describe a capture device are taken", () => {
  for (const args of [
    "",
    '-f dshow -i "video=Capture Card"',
    '-f dshow -rtbufsize 500M -video_size 1920x1080 -framerate 60 -vcodec mjpeg -i video="Capture Card"',
    "-f v4l2 -input_format mjpeg -i /dev/video0",
    "-f avfoundation -framerate 30 -i 0:none",
  ]) {
    assert.doesNotThrow(() => checkCaptureArgs(args), args);
  }
  assert.deepStrictEqual(splitArgs('-i video="Capture Card"'), ["-i", "video=Capture Card"]);
});

test("arguments that could read or write a file are refused", () => {
  for (const args of [
    "-i C:/Users/someone/film.mp4",
    "-f mp4 -i film.mp4",
    "-f dshow -f concat -i list.txt",
    "-f dshow -i video=x -y C:/out.mp4",
    "-f dshow -i video=x -c:v libx264 C:/out.mp4",
    "-f dshow -i video=x -vcodec copy",
    "-f dshow -video_device_load C:/x -i video=x",
    '-f dshow "-y" x -i video=x',
    "-f dshow -i video=x -f dshow -i video=y",
    "-f dshow -i",
    "-f dshow",
    "-i video=x",
    "C:/out.mp4 -f dshow -i video=x",
  ]) {
    assert.throws(() => checkCaptureArgs(args), args);
  }
  assert.throws(() => checkCaptureArgs(["-f"]));
});
