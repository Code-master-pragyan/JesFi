import React from 'react';
import Modal from './Modal';
import Button from './Button';
import { AlertTriangle } from 'lucide-react';

export default function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title = 'Confirm Action',
  message = 'Are you sure you want to proceed? This action cannot be undone.',
  confirmText = 'Delete',
  confirmVariant = 'danger',
  loading = false
}) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} maxWidth="max-w-md">
      <div className="flex items-start gap-4">
        <div className="w-10 h-10 rounded-full bg-red-50 text-[#E52222] flex items-center justify-center shrink-0">
          <AlertTriangle size={20} />
        </div>
        <div className="text-xs text-gray-600 leading-relaxed pt-1">
          {message}
        </div>
      </div>

      <div className="mt-6 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 sm:gap-3 pt-4 border-t border-gray-100">
        <Button variant="secondary" size="md" onClick={onClose} disabled={loading} className="w-full sm:w-auto justify-center">
          Cancel
        </Button>
        <Button
          variant={confirmVariant}
          size="md"
          onClick={onConfirm}
          loading={loading}
          className="w-full sm:w-auto justify-center"
        >
          {confirmText}
        </Button>
      </div>
    </Modal>
  );
}
