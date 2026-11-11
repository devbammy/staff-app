const handleResponse = async (apiCall) => {
  try {
    const { data } = await apiCall;
    return { success: true, data, message: data.message };
  } catch (error) {
    const message =
      error.response?.data?.message || error.message || 'Something went wrong';
    return { success: false, message };
  }
};

export default handleResponse;
