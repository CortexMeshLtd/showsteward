Feature: The licences of what ShowSteward is made with

  @screen @32b/search-notices
  Scenario: I find a component by its name or its licence
    Given I am on the Licences and notices page
    When I type "zod" in "Search components"
    Then the list has:
      | component |
      | zod       |
    When I type "minecraft" in "Search components"
    Then the page says "No component matches that."
    When I type "" in "Search components"
    Then "Electron" is in the list
    When I choose "ISC"
    Then the list has only components with the licence "ISC"
    When I choose "MIT"
    Then the list has only components with the licence "MIT"

  @screen @32b/open-one-notice
  Scenario: The best known components come first, and I read a licence and copy it
    Given I am on the About and support page
    When I press "View notices"
    Then the list starts with:
      | component |
      | Electron  |
      | react     |
      | react-dom |
      | FFmpeg    |
      | the fonts |
    When I press "Show all"
    And I open "zod"
    Then the whole licence of "zod" shows
    And these buttons open:
      | button          | opens          |
      | Project website | zod's own site |
    When I press "Copy"
    Then I am told "Licence text copied"
    And I have copied the whole licence of "zod"

  @screen @32b/save-all-notices
  Scenario: I save every notice as a text file
    Given I am on the Licences and notices page
    When I press "Save all notices as a text file"
    And I cancel choosing where
    Then no file is made
    And I am told nothing
    When I press "Save all notices as a text file"
    And I save it on my desktop
    Then I am told "Notices saved as a text file"
    And the file has every component, with its licence in full

  @screen @32b/own-licence-and-credits
  Scenario: ShowSteward's own licence is there in full, and the credits name what comes with it
    Given I am on the Licences and notices page
    When I open "ShowSteward's own licence"
    Then the whole licence of "ShowSteward" shows
    And the page says:
      | words                                                                                                                                                                                      |
      | PolyForm Strict 1.0.0                                                                                                                                                                      |
      | With extra permissions from Cortex Mesh Ltd: free to use, including on streams that earn money. You can read the code and change it for yourself. Please don't redistribute or rebrand it. |
    And I can press:
      | button           |
      | Copy             |
      | Read the licence |
    When I open "Animation, sound and music credits"
    Then these are in the list:
      | what                           | licence |
      | the built-in sounds            | its own |
      | the fonts                      | its own |
      | the songs of the starter music | CC0     |
