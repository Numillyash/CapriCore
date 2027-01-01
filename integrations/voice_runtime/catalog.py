"""Validated local model selection shared with the desktop voice library."""
import json
from pathlib import Path
from integrations.multilingual import LANGUAGES
from .qwen_provision import RUSSIAN_QWEN_ID

ROOT = Path(__file__).resolve().parents[2]


def selected_voice(language, root=ROOT, *, character_id='capri', validate_turbo=False, stock_voice=False, bill_qwen=False):
    catalog = json.loads((root / 'config/tts-catalog.json').read_text(encoding='utf-8'))
    if bill_qwen and (character_id != 'bill-cipher' or validate_turbo):
        raise ValueError('Bill voice profile mismatch')
    if validate_turbo:
        if language != 'en':
            raise ValueError('Turbo validation requires English')
        selected = 'chatterbox-turbo'
    elif character_id == 'bill-cipher':
        if language != 'ru' or stock_voice:
            raise ValueError('Bill requires a Russian reference')
        selected = RUSSIAN_QWEN_ID if bill_qwen else 'chatterbox-multilingual-v3'
    elif character_id == 'johnny':
        # A character's bound voice has its own backend. The shared Capri
        # preference must never change Johnny's model or device preflight.
        selected = ('chatterbox-multilingual-v3' if stock_voice else
                    {'en': 'chatterbox-turbo', 'ru': RUSSIAN_QWEN_ID}.get(language))
    elif character_id == 'capri':
        selected = ('chatterbox-turbo' if language == 'en'
                    else LANGUAGES.get(language, {}).get('voiceModel', 'chatterbox-multilingual-v3'))
        file = root / 'data/speech/voice-selections.json'
        if file.exists():
            if file.is_symlink() or file.stat().st_size > 65536:
                raise ValueError('Invalid voice selection file')
            for parent in file.parents:
                if parent.is_symlink():
                    raise ValueError('Voice selections cannot follow filesystem links')
            saved = json.loads(file.read_text(encoding='utf-8'))
            if saved.get('schemaVersion') != 1 or not isinstance(saved.get('languages'), dict):
                raise ValueError('Invalid voice selections')
            selected = saved['languages'].get(language, selected)
    else:
        raise ValueError('Unknown voice character')
    model = next((item for item in catalog['models'] if item['id'] == selected), None)
    if not model or language not in model['languages']:
        raise ValueError('Selected voice model does not support this language')
    return model
