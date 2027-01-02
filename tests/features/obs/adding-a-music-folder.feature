Feature: Typing the folder my music is in

  @screen @78b/add-folder-by-typing @obs/browse-fills-the-box
  Scenario: Pasting a folder from File Explorer
    Given I have the folder "Stream music"
    And I have the folder "D:\Friday music"
    And I am on the Sources page
    When I press "Add a folder"
    And I press "Browse…"
    And I choose the folder "Stream music"
    Then "Folder" has the words "D:\Music\Stream music"
    And ShowSteward isn't asked to do anything
    When I choose "Do not stream"
    And I type '"D:\Friday music"' in "Folder"
    And I press the key "Enter"
    Then I am told "Folder added. Scanning now."
    And the list has:
      | folder       | label         |
      | Friday music | Do not stream |

  @core @obs/typed-folder-refused
  Scenario Outline: A typed folder is checked like a chosen one
    Given ShowSteward watches the folder "D:\Music\Stream music"
    When I add the folder "<what>"
    Then I am told "<words>"
    And the only folder ShowSteward watches is "D:\Music\Stream music"

    Examples:
      | what                       | words                                                                                                                |
      | D:\                        | That is a whole drive.                                                                                               |
      | D:\Not there               | That folder can't be opened. Check that it is still there, then try again.                                           |
      | Friday music               | That folder can't be opened. Choose another.                                                                         |
      | D:\Music\Stream music      | ShowSteward already watches that folder.                                                                             |
      | D:\Music\Stream music\Calm | That folder is inside D:\Music\Stream music, which ShowSteward already watches, so its music is in your library.     |
      | D:\Music                   | D:\Music\Stream music, which ShowSteward already watches, is inside that folder. Remove it first, then add this one. |
