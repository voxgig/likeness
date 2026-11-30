# frozen_string_literal: true

require 'open3'
require 'rbconfig'

require_relative 'harness'

# One process loads three generated SDKs. Each declares its entities, typed
# models and copy of the struct library under names of its own.
class SDKsTest < Minitest::Test
  ROOTS = %w[joplin-sdk notion-sdk obsidian-sdk].to_h do |sdk|
    [sdk, File.realpath(File.join(Likeness::VENDOR, sdk, 'rb'))]
  end.freeze

  # The entity each adapter reads, by the SDK that defines it.
  READ = { 'joplin-sdk' => 'Joplin::NoteEntity', 'notion-sdk' => 'Notion::PageEntity',
           'obsidian-sdk' => 'Obsidian::VaultEntity' }.freeze

  LIB = File.join(Harness::ROOT, 'ruby', 'lib')

  def shipped(root)
    Dir.glob('**/*.rb', base: root).reject { |f| f.start_with?('test/') }
  end

  # The top-level names an SDK's shipped files declare.
  def declared(root)
    shipped(root).flat_map do |rel|
      File.read(File.join(root, rel), encoding: 'UTF-8').lines.filter_map do |line|
        line[/\A(?:class|module)\s+([A-Z]\w*)/, 1] || line[/\A([A-Z]\w*)\s*=/, 1]
      end
    end.uniq
  end

  def test_the_sdks_share_no_top_level_name
    shared = ROOTS.values.flat_map { |root| declared(root) }.tally.select { |_, n| n > 1 }.keys.sort
    assert_equal [], shared
  end

  def test_each_entity_likeness_reads_is_defined_by_its_own_sdk
    { 'joplin-sdk' => JoplinSDK.test({}).Note, 'notion-sdk' => NotionSDK.test({}).Page,
      'obsidian-sdk' => ObsidianSDK.test({}).Vault }.each do |sdk, entity|
      assert_equal READ[sdk], entity.class.name
      files = entity.class.instance_methods(false).map { |m| entity.class.instance_method(m).source_location.first }
      assert_equal [File.join(ROOTS[sdk], 'entity')], files.map { |f| File.dirname(File.realpath(f)) }.uniq
    end
  end

  def test_a_command_across_the_three_sources_loads_them_without_a_warning
    ids = %w[sources/list-across-three-sources sources/get-across-three-sources sources/doctor-across-three-sources]
    script = <<~RUBY
      require_relative #{File.join(Harness::ROOT, 'ruby', 'test', 'harness').inspect}
      exits = #{ids.inspect}.map do |id|
        Likeness.run(Harness.build_ctx(Harness.entries('cli').find { |e| e['id'] == id })).exit
      end
      puts exits.inspect
    RUBY
    out, err, status = Open3.capture3(RbConfig.ruby, '-I', LIB, '-e', script)
    assert status.success?, err
    assert out.start_with?("[2, 0, 0]\n"), out
    assert_equal '', err
  end
end
