const mongoose = require('mongoose');
const Booking = require('../models/Booking.model');
const Room = require('../models/Room.model');

class BookingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

exports.createBooking = async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    let booking;

    await session.withTransaction(async () => {
      const room = await Room.findOneAndUpdate(
        { _id: req.body.room },
        { $inc: { bookingVersion: 1 } },
        { new: true, session }
      );
      if (!room) throw new BookingError(404, 'Room not found');

      const checkIn = new Date(req.body.checkIn);
      const checkOut = new Date(req.body.checkOut);
      if (Number.isNaN(checkIn.getTime()) || Number.isNaN(checkOut.getTime()) || checkOut <= checkIn) {
        throw new BookingError(400, 'Invalid booking dates');
      }
      if (req.body.guests > room.capacity) {
        throw new BookingError(400, `Maximum capacity is ${room.capacity} guests`);
      }

      const nights = Math.ceil((checkOut - checkIn) / (1000 * 60 * 60 * 24));
      const totalPrice = nights * room.pricePerNight * 1.15;

      const overlapping = await Booking.exists({
        room: room._id,
        status: { $in: ['Pending', 'Confirmed'] },
        checkIn: { $lt: checkOut },
        checkOut: { $gt: checkIn }
      }).session(session);
      if (overlapping) throw new BookingError(400, 'Room is already booked for these dates');

      const [created] = await Booking.create(
        [{ user: req.user.id, room: room._id, checkIn, checkOut, guests: req.body.guests, totalPrice }],
        { session }
      );
      booking = created;
    });

    res.status(201).json({ success: true, data: booking });
  } catch (err) {
    if (err instanceof BookingError) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    session.endSession();
  }
};

exports.getMyBookings = async (req, res, next) => {
  try {
    const bookings = await Booking.find({ user: req.user.id }).populate('room');
    res.status(200).json({ success: true, count: bookings.length, data: bookings });
  } catch (err) { next(err); }
};

exports.getBookingById = async (req, res, next) => {
  try {
    const booking = await Booking.findById(req.params.id).populate('room user');
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });

    if (
      booking.user._id.toString() !== req.user.id &&
      req.user.role !== 'admin'
    ) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    res.status(200).json({ success: true, data: booking });
  } catch (err) { next(err); }
};

exports.cancelBooking = async (req, res, next) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.user.toString() !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    booking.status = 'Cancelled';
    await booking.save();
    res.status(200).json({ success: true, data: booking });
  } catch (err) { next(err); }
};

exports.getAllBookings = async (req, res, next) => {
  try {
    const bookings = await Booking.find().populate('room user');
    res.status(200).json({ success: true, count: bookings.length, data: bookings });
  } catch (err) { next(err); }
};

exports.updateStatus = async (req, res, next) => {
  try {
    const booking = await Booking.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true });
    res.status(200).json({ success: true, data: booking });
  } catch (err) { next(err); }
};
