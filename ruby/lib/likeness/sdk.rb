# frozen_string_literal: true

module Likeness
  module_function

  # A generated SDK, from the clones `make rb-deps` links onto the load path.
  def require_sdk(feature)
    found = $LOAD_PATH.any? { |dir| File.file?(File.join(dir, "#{feature}.rb")) }
    raise LoadError, "likeness: no #{feature}.rb on the load path - run `make rb-deps`" unless found

    require feature
  end
end
