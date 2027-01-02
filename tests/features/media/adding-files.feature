Feature: Adding files of my own

  @screen @15/add-files-formats @media/a-row-for-each-file
  Scenario: Add several files at once, and see how each one is getting on
    Given I have these files:
      | name             | kind    |
      | Pink card.png    | Picture |
      | party-parrot.mp4 | Video   |
      | Goat scream.flac | Sound   |
      | Plumbo.ttf       | Font    |
    And I am on the Your files page
    When I press "Add files"
    Then the page says:
      | words                                       |
      | Drop pictures, videos, sounds or fonts here |
      | PNG, JPG, WebP, GIF                         |
      | MP4, MOV, WebM                              |
      | MP3, WAV, OGG, FLAC                         |
      | TTF, OTF, WOFF2                             |
    And "Wait to convert videos while I am live" is on
    When I press "Choose files"
    And I choose all four files
    Then only "Pink card.png" is being worked on
    And these say:
      | what             | says    |
      | party-parrot.mp4 | Waiting |
      | Goat scream.flac | Waiting |
      | Plumbo.ttf       | Waiting |
    When every file has had its turn
    Then these say:
      | what             | says  |
      | Pink card.png    | Added |
      | party-parrot.mp4 | Added |
      | Goat scream.flac | Added |
      | Plumbo.ttf       | Added |

  @screen @15/leave-while-converting
  Scenario: A file dropped on the page, one I have already, one that can't be added and one that takes a while
    Given I added the file "Pink card.png"
    And I am on the Add files page
    When I drop the file "Party card.png" on the page
    Then "Party card.png" says "Added"
    When I drop the file "Pink card.png" on the page
    Then "Pink card.png" says "Already added"
    When I drop the file "sketch.psd" on the page
    Then "sketch.psd" says "Not added"
    And "sketch.psd" says "Photoshop files cannot be used here. Export it as a PNG with a see-through background, then drop that in."
    When I drop the file "clip.mov" on the page
    And 60 seconds pass
    Then "clip.mov" says "Converting · 60%"
    And "clip.mov" says "About 40 seconds left."
    When I go to another page
    And 20 seconds pass
    And I open the Add files page
    Then "clip.mov" says "Converting · 80%"
    And "Party card.png" isn't in the list

  @core @15/four-files-together @15/same-picture-kept-once
  Scenario: Files are added in the order I gave them, and kept once
    When I add these files:
      | name             | kind |
      | Pink card.png    | PNG  |
      | party-parrot.mp4 | MP4  |
      | Goat scream.flac | FLAC |
      | Plumbo.ttf       | Font |
    Then the files are added one after the other, in that order
    When I add the file "Pink card.png"
    Then I am told "This file is already in your media library, so it is kept once."
    And I have 4 files of my own
    When ShowSteward restarts
    Then I have 4 files of my own

  @core @media/my-own-file-is-not-touched
  Scenario: The file I added stays as it was on my computer
    Given I have the file "clip.mov"
    When I add the file "clip.mov"
    Then the file "clip.mov" is added
    And on my computer, the file "clip.mov" is as I left it
    When I delete the file "clip.mov"
    Then the file "clip.mov" isn't added
    And on my computer, the file "clip.mov" is as I left it

  @core @media/most-files-of-my-own
  Scenario: There is room for 2000 files of my own
    Given I have 2000 files of my own
    When I add the file "Pink card.png"
    Then I am told "The media library holds at most 2000 files of your own. Remove some you no longer use first."
    And I have 2000 files of my own

  @screen @media/stop-one-on-the-page
  Scenario: Stop one while it is being converted
    Given I have the file "clip.mov"
    And I am on the Add files page
    When I drop the file "clip.mov" on the page
    And 1 second passes
    And I press "Cancel clip.mov"
    Then "clip.mov" says "Cancelled. Nothing was added."
    And I have 0 files of my own
    When I press "Dismiss" on "clip.mov"
    Then "clip.mov" isn't in the list
