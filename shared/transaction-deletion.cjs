function deleteRentalRecords(rentalId, { one, run }) {
  const rental = one('SELECT id, code, reservation_id FROM rentals WHERE id = ?', [rentalId])
  if (!rental) throw new Error('Transaksi sewa tidak ditemukan.')
  const returnRecord = one('SELECT photo_name FROM returns WHERE rental_id = ?', [rentalId])
  const reservation = rental.reservation_id
    ? one("SELECT id, code FROM reservations WHERE id = ? AND status = 'fulfilled'", [rental.reservation_id])
    : null

  run('DELETE FROM payments WHERE rental_id = ?', [rentalId])
  run('DELETE FROM rental_extensions WHERE rental_id = ?', [rentalId])
  run('DELETE FROM returns WHERE rental_id = ?', [rentalId])
  run('DELETE FROM rental_items WHERE rental_id = ?', [rentalId])
  run('DELETE FROM rentals WHERE id = ?', [rentalId])

  const deletedReservation = reservation && !one('SELECT id FROM rentals WHERE reservation_id = ?', [reservation.id])
    ? reservation
    : null
  if (deletedReservation) run('DELETE FROM reservations WHERE id = ?', [deletedReservation.id])

  return { code: rental.code, photoName: returnRecord?.photo_name, deletedReservation }
}

function deleteReservationRecord(reservationId, { one, run }) {
  const reservation = one('SELECT id, code FROM reservations WHERE id = ?', [reservationId])
  if (!reservation) throw new Error('Reservasi tidak ditemukan.')
  run('UPDATE rentals SET reservation_id = NULL WHERE reservation_id = ?', [reservationId])
  run('DELETE FROM reservations WHERE id = ?', [reservationId])
  return reservation
}

module.exports = { deleteRentalRecords, deleteReservationRecord }
