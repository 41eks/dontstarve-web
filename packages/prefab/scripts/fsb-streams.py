"""Mirror FSB5 bank streams as the files the browser plays; import scripts load it with runpy.

mirror_stream(bank, index, destination, check) writes stream `index` (one-based, as vgmstream-cli -s counts) of
`<bank>.fsb` to `destination/<bank>.fsb-<index>.<ogg|wav>`, or with check compares the existing file:
  Vorbis banks  the sample's own Vorbis packets in an Ogg stream, not re-encoded
  PCM16 banks   vgmstream-cli -i output, compared with the source's `<bank>.fsb#<index>.wav` where one exists

FSB5 stores each Vorbis sample as length-prefixed audio packets and replaces the three Vorbis headers with the
CRC-32 of the setup header. The identification and comment headers are rebuilt from the sample header, the setup
header comes from fsb-vorbis-setup.json, and the audio packets are copied unchanged into Ogg pages. The last page's
granule position is the sample's length, so decoders trim the final block to the same samples vgmstream writes.
Reading packet block sizes needs libvorbis.
"""
import base64
import ctypes
import ctypes.util
import json
import struct
import subprocess
import tempfile
from functools import cache, lru_cache
from pathlib import Path

SETUP_HEADERS = Path(__file__).with_name('fsb-vorbis-setup.json')
FREQUENCIES = {
    0: 4000, 1: 8000, 2: 11000, 3: 11025, 4: 16000, 5: 22050, 6: 24000, 7: 32000, 8: 44100, 9: 48000, 10: 96000,
}
CODEC_PCM16 = 2
CODEC_VORBIS = 15
CHUNK_CHANNELS = 1
CHUNK_FREQUENCY = 2
CHUNK_VORBISDATA = 11
# FMOD encodes Vorbis with 256 / 2048 sample blocks.
BLOCKSIZE_EXPONENTS = (8, 11)
OGG_SERIAL = 1
PAGE_BODY_BYTES = 4096


class Sample:
    def __init__(self, codec, frequency, channels, samples, data, setup_crc):
        self.codec = codec
        self.frequency = frequency
        self.channels = channels
        self.samples = samples
        self.data = data
        self.setup_crc = setup_crc


# Banks run to 60 MB; callers mirror streams sorted by bank.
@lru_cache(maxsize=2)
def read_bank(path):
    """The bank's codec and its samples, in one-based stream order at index - 1."""
    data = Path(path).read_bytes()
    if data[:4] != b'FSB5':
        raise ValueError(f'{path} is not an FSB5 bank')
    version, count, headers_size, names_size, data_size, codec = struct.unpack_from('<IIIIII', data, 4)
    offset = 64 if version == 0 else 60
    data_start = offset + headers_size + names_size
    entries = []
    for _ in range(count):
        raw, = struct.unpack_from('<Q', data, offset)
        offset += 8
        more = raw & 1
        frequency = FREQUENCIES[(raw >> 1) & 0xF]
        channels = ((raw >> 5) & 1) + 1
        start = ((raw >> 6) & 0xFFFFFFF) * 16
        samples = (raw >> 34) & 0x3FFFFFFF
        setup_crc = None
        while more:
            chunk, = struct.unpack_from('<I', data, offset)
            offset += 4
            more = chunk & 1
            size = (chunk >> 1) & 0xFFFFFF
            kind = chunk >> 25
            if kind == CHUNK_CHANNELS:
                channels = data[offset]
            elif kind == CHUNK_FREQUENCY:
                frequency, = struct.unpack_from('<I', data, offset)
            elif kind == CHUNK_VORBISDATA:
                setup_crc, = struct.unpack_from('<I', data, offset)
            offset += size
        entries.append([codec, frequency, channels, samples, start, setup_crc])
    result = []
    for i, (codec, frequency, channels, samples, start, setup_crc) in enumerate(entries):
        end = entries[i + 1][4] if i + 1 < len(entries) else data_size
        payload = data[data_start + start:data_start + end]
        result.append(Sample(codec, frequency, channels, samples, payload, setup_crc))
    return codec, result


@cache
def _setup_headers():
    headers = json.loads(SETUP_HEADERS.read_text())['headers']
    return {int(crc): base64.b64decode(header) for crc, header in headers.items()}


class _VorbisInfo(ctypes.Structure):
    _fields_ = [
        ('version', ctypes.c_int), ('channels', ctypes.c_int), ('rate', ctypes.c_long),
        ('bitrate_upper', ctypes.c_long), ('bitrate_nominal', ctypes.c_long), ('bitrate_lower', ctypes.c_long),
        ('bitrate_window', ctypes.c_long), ('codec_setup', ctypes.c_void_p),
    ]


class _VorbisComment(ctypes.Structure):
    _fields_ = [
        ('user_comments', ctypes.c_void_p), ('comment_lengths', ctypes.c_void_p), ('comments', ctypes.c_int),
        ('vendor', ctypes.c_char_p),
    ]


class _OggPacket(ctypes.Structure):
    _fields_ = [
        ('packet', ctypes.c_char_p), ('bytes', ctypes.c_long), ('b_o_s', ctypes.c_long), ('e_o_s', ctypes.c_long),
        ('granulepos', ctypes.c_int64), ('packetno', ctypes.c_int64),
    ]


_libvorbis = None


def _vorbis():
    global _libvorbis
    if _libvorbis is None:
        name = ctypes.util.find_library('vorbis')
        if not name:
            raise SystemExit('libvorbis is required to read Vorbis packet block sizes')
        _libvorbis = ctypes.CDLL(name)
        _libvorbis.vorbis_packet_blocksize.restype = ctypes.c_long
    return _libvorbis


class _Decoder:
    """libvorbis's view of the three headers, used only for vorbis_packet_blocksize."""

    def __init__(self, headers):
        lib = _vorbis()
        self.info = _VorbisInfo()
        self.comment = _VorbisComment()
        lib.vorbis_info_init(ctypes.byref(self.info))
        lib.vorbis_comment_init(ctypes.byref(self.comment))
        for number, header in enumerate(headers):
            packet = _packet(header, number)
            packet.b_o_s = number == 0
            if lib.vorbis_synthesis_headerin(ctypes.byref(self.info), ctypes.byref(self.comment), ctypes.byref(packet)):
                raise ValueError(f'libvorbis rejected rebuilt header {number}')

    def blocksize(self, data):
        size = _vorbis().vorbis_packet_blocksize(ctypes.byref(self.info), ctypes.byref(_packet(data, 3)))
        if size <= 0:
            raise ValueError('libvorbis could not read an audio packet')
        return size

    def __del__(self):
        if _libvorbis is not None:
            _libvorbis.vorbis_comment_clear(ctypes.byref(self.comment))
            _libvorbis.vorbis_info_clear(ctypes.byref(self.info))


def _packet(data, number):
    packet = _OggPacket()
    packet.packet = data
    packet.bytes = len(data)
    packet.packetno = number
    return packet


def _identification_header(channels, frequency):
    short, long = BLOCKSIZE_EXPONENTS
    return b'\x01vorbis' + struct.pack('<IBIiiiBB', 0, channels, frequency, 0, 0, 0, (long << 4) | short, 1)


def _comment_header():
    vendor = b'dontstarve-web fsb_ogg'
    return b'\x03vorbis' + struct.pack('<I', len(vendor)) + vendor + struct.pack('<I', 0) + b'\x01'


def _crc_table():
    table = []
    for i in range(256):
        r = i << 24
        for _ in range(8):
            r = ((r << 1) ^ 0x04C11DB7) if r & 0x80000000 else r << 1
        table.append(r & 0xFFFFFFFF)
    return table


_CRC = _crc_table()


def _ogg_crc(data):
    crc = 0
    for byte in data:
        crc = ((crc << 8) & 0xFFFFFFFF) ^ _CRC[((crc >> 24) & 0xFF) ^ byte]
    return crc


class _OggWriter:
    def __init__(self):
        self.out = bytearray()
        self.sequence = 0
        self.segments = []
        self.body = bytearray()
        self.page_granule = -1
        self.continued = False

    def packet(self, data, granule):
        remaining = data
        while True:
            take = min(len(remaining), 255)
            self.segments.append(take)
            self.body += remaining[:take]
            remaining = remaining[take:]
            if take < 255:
                break
            if len(self.segments) == 255:
                # A packet that fills the segment table continues on the next page.
                self.flush(continues=True)
        self.page_granule = granule
        if len(self.segments) >= 255:
            self.flush()

    def flush(self, continues=False, last=False):
        if not self.segments:
            return
        flags = (0x01 if self.continued else 0) | (0x02 if self.sequence == 0 else 0) | (0x04 if last else 0)
        header = bytearray(b'OggS\x00' + struct.pack('<BqIII', flags, self.page_granule, OGG_SERIAL, self.sequence, 0))
        header += bytes([len(self.segments)]) + bytes(self.segments)
        page = header + self.body
        struct.pack_into('<I', page, 22, _ogg_crc(page))
        self.out += page
        self.sequence += 1
        self.segments = []
        self.body = bytearray()
        self.page_granule = -1
        self.continued = continues


def audio_packets(sample):
    offset = 0
    data = sample.data
    while offset + 2 <= len(data):
        size, = struct.unpack_from('<H', data, offset)
        if size == 0:
            break
        offset += 2
        yield data[offset:offset + size]
        offset += size


def vorbis_ogg(sample):
    """The sample's Vorbis packets in an Ogg Vorbis stream."""
    if sample.codec != CODEC_VORBIS:
        raise ValueError('not a Vorbis sample')
    try:
        setup = _setup_headers()[sample.setup_crc]
    except KeyError:
        raise SystemExit(f'No Vorbis setup header for CRC {sample.setup_crc}; add it to {SETUP_HEADERS.name}')
    headers = [_identification_header(sample.channels, sample.frequency), _comment_header(), setup]
    decoder = _Decoder(headers)
    writer = _OggWriter()
    writer.packet(headers[0], 0)
    writer.flush()
    writer.packet(headers[1], 0)
    writer.packet(headers[2], 0)
    writer.flush()
    packets = list(audio_packets(sample))
    granule = 0
    previous = 0
    for i, data in enumerate(packets):
        size = decoder.blocksize(data)
        granule = granule + (previous + size) // 4 if previous else 0
        previous = size
        last = i == len(packets) - 1
        if last:
            if granule < sample.samples:
                raise ValueError(f'packets hold {granule} samples, fewer than the header\'s {sample.samples}')
            granule = sample.samples
            # FFmpeg, which Chromium decodes with, reads a short final granule on the first audio page as start
            # trimming; on a later page of its own it trims the end.
            writer.flush()
        writer.packet(data, granule)
        if last:
            writer.flush(last=True)
        elif len(writer.body) >= PAGE_BODY_BYTES:
            writer.flush()
    return bytes(writer.out)


def stream_file(bank, index):
    """The runtime file name and bytes of one-based stream `index` of the `<bank>.fsb` path."""
    bank = Path(bank)
    codec, samples = read_bank(bank)
    if not 0 < index <= len(samples):
        raise SystemExit(f'{bank} has no stream {index}')
    if codec == CODEC_VORBIS:
        return f'{bank.name}-{index}.ogg', vorbis_ogg(samples[index - 1])
    if codec != CODEC_PCM16:
        raise SystemExit(f'{bank} uses FSB5 codec {codec}, which is not mirrored')
    with tempfile.TemporaryDirectory() as directory:
        wav = Path(directory) / 'stream.wav'
        subprocess.run(
            ['/usr/bin/vgmstream-cli', '-i', '-s', str(index), '-o', str(wav), str(bank)],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
        )
        decoded = wav.read_bytes()
    extracted = bank.with_name(f'{bank.name}#{index}.wav')
    if extracted.is_file() and extracted.read_bytes() != decoded:
        raise SystemExit(f'{extracted} differs from the decoded source stream')
    return f'{bank.name}-{index}.wav', decoded


def mirror_stream(bank, index, destination, check):
    """Write, or with check compare, the stream's runtime file in `destination`; return its path."""
    name, data = stream_file(bank, index)
    target = Path(destination) / name
    if check:
        if not target.is_file() or target.read_bytes() != data:
            raise SystemExit(f'{target} differs from its source stream')
    elif not target.is_file() or target.read_bytes() != data:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    return target
