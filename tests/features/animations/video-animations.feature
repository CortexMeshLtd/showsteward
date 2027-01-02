Feature: An animation that is a video

  @screen @18/where-and-how-big
  Scenario: Where it shows
    Given I have the animation "Party parrot", with:
      | what           | is           |
      | Made with      | Video        |
      | Where it shows | Whole screen |
    And I have the animation "Party parrot" open
    When I set "Where it shows" to "Corner"
    And 1 second passes
    Then the preview shows the video "in the bottom right corner, just under a third of the screen wide"
    And the page says "Saved"
    When I set "Where it shows" to "Bottom, full width"
    And 1 second passes
    Then the preview shows the video "along the bottom, from side to side"
    When I set "Where it shows" to "Whole screen"
    And 1 second passes
    Then the preview shows the video "over the whole screen"
    When my disk is full
    And I set "Volume" to "40%"
    And 1 second passes
    Then the page says "Not saved"
    And I can press "Try again"

  @screen @animations/video-size-and-volume
  Scenario Outline: How big and how loud it is
    Given I have the animation "Party parrot", with:
      | what      | is    |
      | Made with | Video |
    And I have the animation "Party parrot" open
    When I set "Size" to "<size>"
    And I set "Volume" to "<volume>"
    And 1 second passes
    Then the page says "Saved"
    And the page has no "Save"
    When I go to another page and come back
    Then "Size" is set to "<size>"
    And "Volume" is set to "<volume>"

    Examples:
      | size | volume |
      | 10%  | 0%     |
      | 50%  | 40%    |

  @screen @18/another-video
  Scenario: Put another video in its place
    Given I have the animation "Party parrot", with:
      | what           | is     |
      | Made with      | Video  |
      | Where it shows | Corner |
      | Size           | 50%    |
    And I have the file "Long parrot.mp4", with:
      | what   | is  |
      | Length | 5 s |
    And I have the animation "Party parrot" open
    When I press "Change…" on "Video"
    And I choose the file "Long parrot.mp4"
    Then the preview shows "Long parrot.mp4"
    And the animation "Party parrot" has:
      | what           | is     |
      | Where it shows | Corner |
      | Size           | 50%    |
      | Length         | 5 s    |

  @core @18/name-tag-off
  Scenario: The next play has my change, with the tag or without it
    Given I have the animation "Party parrot", with:
      | what      | is    |
      | Made with | Video |
    And "!parrot" plays the animation "Party parrot"
    When I change the animation "Party parrot" to have:
      | what                | is     |
      | Where it shows      | Corner |
      | Volume              | 40%    |
      | Show who set it off | off    |
    And Kettle_Kat says "!parrot" in chat
    Then the animation "Party parrot" plays with:
      | what           | is     |
      | Where it shows | Corner |
      | Volume         | 40%    |
      | Name tag       | none   |
    When I change the animation "Party parrot" to have:
      | what                | is |
      | Show who set it off | on |
    And Kettle_Kat says "!parrot" in chat
    Then the animation "Party parrot" plays with:
      | what     | is                  |
      | Name tag | Kettle_Kat, !parrot |
