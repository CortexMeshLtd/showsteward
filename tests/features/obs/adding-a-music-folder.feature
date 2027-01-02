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
  Scenario: A typed folder is checked like a chosen one
    Given ShowSteward watches the folder "D:\Music\Stream music"
    When I add the folder "Friday music"
    Then I am told "That folder can't be opened. Choose another."
    And the only folder ShowSteward watches is "D:\Music\Stream music"
